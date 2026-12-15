import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { einwilligung, session, user } from "../src/lib/db/schema";
import { BEDINGUNGEN_DATEI, DATENSCHUTZ_DATEI, einwilligungsFassung, leseRechtstext, meldeInhalte, rechtstexte } from "../src/lib/inhalte";
import { RechtstextMarkdown } from "../src/components/rechtstext";
import { KiAuswahl } from "../src/components/check/ki-auswahl";
import { DatenschutzHinweis } from "../src/components/datenschutz-hinweis";
import { Fusszeile } from "../src/components/fusszeile";
import DatenschutzSeite from "../src/app/datenschutz/page";
import NutzungsbedingungenSeite from "../src/app/nutzungsbedingungen/page";
import { meldeEinwilligung } from "../src/lib/konto-start";
import * as kontoRoute from "../src/app/api/konto/route";
import { anfrage, anmelden, letzterCode, testKonten } from "./konto-fixtures";
import { setzeEnv } from "./fixtures";

type Kontext = { after: (fn: () => void) => void };

/** Points KOMPASS_INHALTE_DIR at a temporary folder with these files. */
function inhalte(t: Kontext, dateien: Record<string, string>) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kompass-inhalte-"));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(dateien)) fs.writeFileSync(path.join(ordner, name), text);
  setzeEnv(t, { KOMPASS_INHALTE_DIR: ordner });
  return ordner;
}

const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const istNotFound = (fehler: unknown) => String((fehler as { digest?: string }).digest).startsWith("NEXT_HTTP_ERROR_FALLBACK;404");

test("the repository ships both legal texts as placeholders", (t) => {
  setzeEnv(t, { KOMPASS_INHALTE_DIR: undefined });
  for (const datei of [DATENSCHUTZ_DATEI, BEDINGUNGEN_DATEI] as const) {
    const text = leseRechtstext(datei);
    assert.ok(text?.includes("Platzhalter"), `${datei} says it is a placeholder`);
    // Neutral examples only: no real addresses or hosts.
    assert.doesNotMatch(text!, /@|https?:\/\/|www\./, datei);
  }
});

test("legal texts are read at request time; missing or blank files hide their pages and links", (t) => {
  const ordner = inhalte(t, { [DATENSCHUTZ_DATEI]: " \n" });
  assert.deepEqual(rechtstexte(), { datenschutz: false, nutzungsbedingungen: false });
  assert.equal(einwilligungsFassung(), null);
  assert.throws(() => DatenschutzSeite(), istNotFound);
  assert.throws(() => NutzungsbedingungenSeite(), istNotFound);
  assert.equal(renderToStaticMarkup(createElement(Fusszeile)), "", "no footer without lines or legal texts");
  const infos: string[] = [];
  t.mock.method(console, "info", (text: string) => { infos.push(text); });
  t.mock.method(console, "warn", () => {});
  meldeInhalte();
  assert.ok(infos.some((text) => text.includes(DATENSCHUTZ_DATEI) && text.includes(BEDINGUNGEN_DATEI)), "start log names the missing legal texts");

  // Added later, without a restart.
  fs.writeFileSync(path.join(ordner, DATENSCHUTZ_DATEI), "# Datenschutz\n\nText A");
  assert.deepEqual(rechtstexte(), { datenschutz: true, nutzungsbedingungen: false });
  assert.match(renderToStaticMarkup(DatenschutzSeite()), /<h1>Datenschutz<\/h1>[\s\S]*Text A/);
  assert.throws(() => NutzungsbedingungenSeite(), istNotFound);
  const fuss = renderToStaticMarkup(createElement(Fusszeile));
  assert.match(fuss, /href="\/datenschutz"/);
  assert.doesNotMatch(fuss, /nutzungsbedingungen/);
});

test("operator footer links come before the legal links; only web links open a new tab", (t) => {
  const betreiber = (fusszeilenLinks: { text: string; url: string }[]) =>
    JSON.stringify({ name: "X", fusszeilenLinks });
  const ordner = inhalte(t, { "betreiber.json": betreiber([
    { text: "Kontakt", url: "mailto:kontakt@example.org" },
    { text: "GitHub", url: "https://example.org/code" },
  ]) });
  const fuss = renderToStaticMarkup(createElement(Fusszeile));
  assert.match(fuss, /<a href="mailto:kontakt@example.org" class="btn-text"[^>]*>Kontakt<\/a>/, "mail link without new tab");
  assert.match(fuss, /<a href="https:\/\/example.org\/code" target="_blank" rel="noopener noreferrer"[^>]*>GitHub<\/a>/);
  assert.doesNotMatch(fuss, /datenschutz/, "no privacy link without its text");

  fs.writeFileSync(path.join(ordner, DATENSCHUTZ_DATEI), "# Datenschutz");
  const mitDatenschutz = renderToStaticMarkup(createElement(Fusszeile));
  const reihenfolge = ["Kontakt", "GitHub", "Datenschutz"].map((text) => mitDatenschutz.indexOf(`>${text}</a>`));
  assert.ok(reihenfolge.every((stelle, i) => stelle > (reihenfolge[i - 1] ?? -1)), mitDatenschutz);
});

test("the consent version names each existing text with its SHA-256, so any edit changes it", (t) => {
  const ordner = inhalte(t, { [DATENSCHUTZ_DATEI]: "A", [BEDINGUNGEN_DATEI]: "B" });
  assert.equal(einwilligungsFassung(), `datenschutz.md:${sha16("A")} nutzungsbedingungen.md:${sha16("B")}`);
  fs.writeFileSync(path.join(ordner, BEDINGUNGEN_DATEI), "B2");
  assert.equal(einwilligungsFassung(), `datenschutz.md:${sha16("A")} nutzungsbedingungen.md:${sha16("B2")}`);
  fs.rmSync(path.join(ordner, DATENSCHUTZ_DATEI));
  assert.equal(einwilligungsFassung(), `nutzungsbedingungen.md:${sha16("B2")}`);
});

test("legal Markdown renders without raw HTML, images or unsafe links", () => {
  const html = renderToStaticMarkup(createElement(RechtstextMarkdown, { text: [
    "# Titel",
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "![Zähler](https://tracker.example/pixel.png)",
    "[Skript](javascript:alert(1)) [Daten](data:text/html,x) [Fremd](//fremd.example) [Schräg](/\\fremd.example) [Unverschlüsselt](http://example.org)",
    "[Web](https://example.org) [Mail](mailto:datenschutz@example.org) [Seite](/nutzungsbedingungen) [Anker](#rechte)",
  ].join("\n\n") }));
  assert.match(html, /<h1>Titel<\/h1>/);
  for (const verboten of ["<script", "alert(1)</script", "<img", "onerror", "tracker.example", "javascript:", "data:text", "//fremd.example", "\\fremd.example", "http://"]) {
    assert.ok(!html.includes(verboten), `${verboten} in ${html}`);
  }
  assert.match(html, /<a href="https:\/\/example.org" target="_blank" rel="noopener noreferrer">Web<\/a>/);
  assert.match(html, /<a href="mailto:datenschutz@example.org">Mail<\/a>/);
  assert.match(html, /<a href="\/nutzungsbedingungen">Seite<\/a>/);
  assert.match(html, /<a href="#rechte">Anker<\/a>/);
  assert.match(html, /Skript/, "the text of a removed link stays");
});

test("the privacy notice names the AI provider only with AI, and links the privacy page only when it exists", () => {
  const html = (props: Parameters<typeof DatenschutzHinweis>[0]) => renderToStaticMarkup(createElement(DatenschutzHinweis, props));
  for (const variante of ["kurz", "ausfuehrlich"] as const) {
    const ohneKi = html({ variante, kiAnbieter: null, konten: false, datenschutzSeite: false });
    assert.match(ohneKi, /Browser-Tab/);
    assert.doesNotMatch(ohneKi, /KI|Anbieter|Server|href/);
    const mitKi = html({ variante, kiAnbieter: "Anthropic", konten: true, datenschutzSeite: true });
    assert.match(mitKi, /Server[^.]*Anthropic/);
    assert.match(mitKi, /Ohne Anmeldung/);
    assert.match(mitKi, /Maßnahmen mit ihren Fixierungen/);
    assert.match(mitKi, /Titel und Status ausgewählter Maßnahmen.*Notizen bleiben im Konto/);
    assert.match(mitKi, /href="\/datenschutz"/);
  }
  assert.match(html({ variante: "ausfuehrlich", kiAnbieter: "Mistral AI", konten: false, datenschutzSeite: false }), /Auswertung oder direkt die Beratung.*Antworten.*Nachrichten.*Mistral AI/);
  assert.equal(html({ variante: "chat", kiAnbieter: null, konten: true, datenschutzSeite: true }), "");
  assert.match(html({ variante: "chat", kiAnbieter: "OpenAI", konten: false, datenschutzSeite: false }), /OpenAI/);
});

test("provider selection shows the route, storage location, search capability and opt-out", () => {
  const optionen = [
    { id: "mistral", name: "Mistral AI", speicherort: "EU" },
    { id: "anthropic", name: "Anthropic", speicherort: "USA" },
  ] as const;
  const html = (anbieter: "mistral" | "anthropic" | null) => renderToStaticMarkup(createElement(KiAuswahl, {
    optionen: [...optionen], serverort: "Beispielstadt", anbieter, bestaetigen: false, konten: true, onWechsel() {},
  }));
  assert.match(html("mistral"), /Server in Beispielstadt → Mistral AI .*EU.*Ohne Websuche/);
  assert.match(html("anthropic"), /Server in Beispielstadt → Anthropic .*USA.*Mit Websuche, außer bei angehängten Dokumenten/);
  assert.match(html(null), /Ohne KI.*keine Daten an KI-Anbieter/);
});

test("with KONTO_EINWILLIGUNG, signing in needs consent to the current texts, stored once per version", async (t) => {
  const ordner = inhalte(t, { [DATENSCHUTZ_DATEI]: "# Datenschutz", [BEDINGUNGEN_DATEI]: "# Bedingungen" });
  let jetzt = new Date("2026-12-01T10:00:00Z");
  const { dienste, mails, schliessen } = await testKonten({ einwilligung: true, jetzt: () => jetzt });
  t.after(schliessen);
  assert.equal(dienste.einwilligung, true);
  const email = "neu@kommune.de";
  const fassung = einwilligungsFassung()!;
  const anmeldung = (body: Record<string, unknown>) => dienste.auth.handler(anfrage("/api/auth/sign-in/email-otp", { body: { email, ...body } }));

  await dienste.auth.handler(anfrage("/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" } }));
  const code = letzterCode(mails);
  const ohne = await anmeldung({ otp: code });
  assert.equal(ohne.status, 400);
  assert.equal((await ohne.json()).code, "EINWILLIGUNG_FEHLT");
  const veraltet = await anmeldung({ otp: code, einwilligung: `datenschutz.md:${sha16("alt")}` });
  assert.equal(veraltet.status, 409);
  assert.equal((await veraltet.json()).code, "EINWILLIGUNG_VERALTET");
  assert.equal((await dienste.db.select().from(user)).length, 0, "no account without consent");

  // Refusals come before the code check, so the code is still valid.
  const ok = await anmeldung({ otp: code, einwilligung: fassung });
  assert.equal(ok.status, 200, await ok.clone().text());
  const [konto] = await dienste.db.select().from(user);
  const zeilen = () => dienste.db.select().from(einwilligung).where(eq(einwilligung.userId, konto.id)).orderBy(einwilligung.erteiltAm);
  assert.deepEqual(await zeilen(), [{ userId: konto.id, fassung, erteiltAm: jetzt }]);

  // The same version again keeps the first consent time.
  const erste = jetzt;
  jetzt = new Date("2026-12-05T10:00:00Z");
  await anmelden(dienste, mails, email, { zusatz: { einwilligung: fassung } });
  assert.deepEqual(await zeilen(), [{ userId: konto.id, fassung, erteiltAm: erste }]);

  // Changed terms need new consent, also from existing members.
  fs.writeFileSync(path.join(ordner, BEDINGUNGEN_DATEI), "# Bedingungen, neu");
  const neueFassung = einwilligungsFassung()!;
  assert.notEqual(neueFassung, fassung);
  await dienste.auth.handler(anfrage("/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" } }));
  assert.equal((await anmeldung({ otp: letzterCode(mails), einwilligung: fassung })).status, 409);
  await anmelden(dienste, mails, email, { zusatz: { einwilligung: neueFassung } });
  assert.deepEqual((await zeilen()).map((z) => [z.fassung, z.erteiltAm]), [[fassung, erste], [neueFassung, jetzt]]);

  // Consent records go with the account.
  await dienste.konten.beantrageLoeschung(konto.id);
  assert.equal(await dienste.konten.loescheEndgueltig(konto.id), true);
  assert.equal((await dienste.db.select().from(einwilligung)).length, 0);
});

test("with KONTO_EINWILLIGUNG but no legal texts, no codes are sent and nobody signs in", async (t) => {
  inhalte(t, {});
  const { dienste, mails, schliessen } = await testKonten({ einwilligung: true });
  t.after(schliessen);
  const res = await dienste.auth.handler(anfrage("/api/auth/email-otp/send-verification-otp", { body: { email: "a@kommune.de", type: "sign-in" } }));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "EINWILLIGUNG_OHNE_TEXTE");
  assert.equal(mails.length, 0);
  const warnungen: string[] = [];
  t.mock.method(console, "warn", (text: string) => { warnungen.push(text); });
  meldeEinwilligung({ einwilligung: true });
  assert.match(warnungen.join("\n"), /KONTO_EINWILLIGUNG.*abgelehnt/);
});

test("without KONTO_EINWILLIGUNG, sign-in needs and stores no consent", async (t) => {
  inhalte(t, { [DATENSCHUTZ_DATEI]: "# Datenschutz" });
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  await anmelden(dienste, mails, "a@kommune.de");
  assert.equal((await dienste.db.select().from(einwilligung)).length, 0);
});

test("sessions store no IP address or user agent unless KONTO_SITZUNG_IP_UA is set, and work without them", async (t) => {
  setzeEnv(t, { TRUSTED_PROXY_IP_HEADER: "x-real-ip" });
  const headers = { "user-agent": "Testbrowser/1.0", "x-real-ip": "198.51.100.7" };

  const ohne = await testKonten();
  t.after(ohne.schliessen);
  const cookie = await anmelden(ohne.dienste, ohne.mails, "a@kommune.de", { headers });
  const [gespeichert] = await ohne.dienste.db.select().from(session);
  assert.equal(gespeichert.ipAddress, null);
  assert.equal(gespeichert.userAgent, null);
  assert.equal((await ohne.dienste.auth.api.getSession({ headers: new Headers({ cookie, ...headers }) }))?.user.email, "a@kommune.de");
  const konto = await kontoRoute.GET(anfrage("/api/konto", { cookie, headers }));
  assert.equal(konto.status, 200, "account routes accept the session");

  // Renewal after a day still works and stores nothing.
  const ablauf = new Date(Date.now() + 28 * 86_400_000);
  await ohne.dienste.db.update(session).set({ expiresAt: ablauf }).where(eq(session.id, gespeichert.id));
  const erneuert = await ohne.dienste.auth.handler(anfrage("/api/auth/get-session", { cookie, headers }));
  assert.equal(erneuert.status, 200);
  assert.equal((await erneuert.json())?.user?.email, "a@kommune.de");
  const [danach] = await ohne.dienste.db.select().from(session);
  assert.ok(danach.expiresAt > ablauf, "the session was renewed");
  assert.equal(danach.ipAddress, null);
  assert.equal(danach.userAgent, null);

  const mit = await testKonten({ sitzungIpUa: true });
  t.after(mit.schliessen);
  await anmelden(mit.dienste, mit.mails, "b@kommune.de", { headers });
  const [mitDaten] = await mit.dienste.db.select().from(session);
  assert.equal(mitDaten.ipAddress, "198.51.100.7");
  assert.equal(mitDaten.userAgent, "Testbrowser/1.0");

  // Turning the setting off clears what earlier sessions stored, at the next start.
  assert.equal(await mit.dienste.konten.entferneSitzungsGeraetedaten(), 1);
  const [bereinigt] = await mit.dienste.db.select().from(session);
  assert.equal(bereinigt.ipAddress, null);
  assert.equal(bereinigt.userAgent, null);
  assert.equal(await mit.dienste.konten.entferneSitzungsGeraetedaten(), 0);
});
