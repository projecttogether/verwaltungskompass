import test from "node:test";
import assert from "node:assert/strict";
import { anfrage, anmelden, beispielStand, params, testKonten } from "./konto-fixtures";
import { katalog } from "./fixtures";
import * as route from "../src/app/api/bewertungen/[id]/fortschritt/route";
import * as bewertung from "../src/app/api/bewertungen/[id]/route";
import { auswahl, gleicheMassnahme, MAX_AUSWAHL, MAX_NOTIZ, type Fortschritt } from "../src/lib/fortschritt";
import { ladeGrundlage } from "../src/lib/beratung-grundlage";
import type { BewertungKontext } from "../src/lib/bewertung";
import { leseMitglied } from "../src/lib/konto-dienste";

test("only the owner can select a saved suggestion and update its progress, even after a refresh", async (t) => {
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "a@example.org");
  const fremd = await anmelden(dienste, mails, "b@example.org");
  const mitglied = (await leseMitglied(dienste, new Headers({ cookie })))!;
  const stand = beispielStand({ phase: "chat", katalog: katalog() });
  const start = await dienste.bewertungen.erstelle(mitglied.id, stand);
  assert.ok(typeof start === "object");
  const { id } = start;
  const pfad = `/api/bewertungen/${id}/fortschritt`;
  const lade = (auth?: string) => route.GET(anfrage(pfad, { cookie: auth }), params(id));
  const sende = (body: unknown, auth = cookie, origin?: string | null) =>
    route.PUT(anfrage(pfad, { methode: "PUT", cookie: auth, origin, body }), params(id));
  const liste = async (): Promise<Fortschritt[]> => (await (await lade(cookie)).json()).fortschritt;
  const massnahme = auswahl(stand.katalog!.massnahmen[0], stand.kontext);
  const neu = { massnahme, status: "geplant", notiz: "  Nur intern  " };

  assert.equal((await lade()).status, 401);
  assert.equal((await lade(fremd)).status, 404);
  assert.equal((await sende(neu, fremd)).status, 404);
  assert.equal((await sende(neu, "")).status, 401);
  assert.equal((await sende(neu, cookie, null)).status, 403);
  assert.equal((await sende(neu, cookie, "https://fremd.example")).status, 403);
  assert.equal((await sende({ ...neu, notiz: "x".repeat(17_000) })).status, 413);
  for (const falsch of [{ status: "ungültig" }, { notiz: "x".repeat(MAX_NOTIZ + 1) }, { notiz: "\0" }, { notiz: "\ud800" },
    { massnahme: { ...massnahme, titel: "x".repeat(201) } }, { fassung: crypto.randomUUID() }, { userId: mitglied.id }]) {
    assert.equal((await sende({ ...neu, ...falsch })).status, 400);
  }
  assert.equal((await sende({ ...neu, massnahme: { ...massnahme, beschreibung: "Etwas anderes" } })).status, 409);
  assert.equal((await sende({ ...neu, massnahme: { ...massnahme, kommune: "Andere Stadt" } })).status, 409);
  assert.deepEqual(await liste(), []);

  const result = await sende(neu);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal((await sende(neu)).status, 409);
  const [eintrag] = await liste();
  assert.equal(eintrag.notiz, "Nur intern");
  assert.equal(eintrag.status, "geplant");
  assert.deepEqual(eintrag.massnahme, massnahme);
  const aenderung = { fassung: eintrag.fassung, status: "in_umsetzung", notiz: "x".repeat(MAX_NOTIZ) };
  assert.equal((await sende(aenderung, fremd)).status, 404);
  const parallel = await Promise.all([sende(aenderung), sende(aenderung)]);
  assert.deepEqual(parallel.map((r) => r.status).sort(), [200, 409]);

  // A normal assessment write never carries notes or changes the independent selection.
  const andererKatalog = katalog(massnahme.titel);
  andererKatalog.massnahmen[0].beschreibung = "Andere Aufgabe mit gleichem Titel";
  assert.equal(gleicheMassnahme(massnahme, auswahl(andererKatalog.massnahmen[0], stand.kontext)), false);
  const neuStand = { ...stand, katalog: andererKatalog, fortschritt: [] };
  assert.equal((await bewertung.PUT(anfrage(pfad, { methode: "PUT", cookie, body: { stand: neuStand, revision: 1 } }), params(id))).status, 200);
  const [erhalten] = await liste();
  assert.equal(erhalten.status, "in_umsetzung");
  assert.equal(erhalten.notiz, aenderung.notiz);
  assert.deepEqual(erhalten.massnahme, massnahme);
  assert.deepEqual((await dienste.bewertungen.liste(mitglied.id))[0].status, ["in_umsetzung"]);
  for (const daten of [await dienste.bewertungen.liste(mitglied.id), await dienste.bewertungen.lade(mitglied.id, id), await dienste.admin.bewertung(id)]) {
    assert.equal(JSON.stringify(daten).includes(aenderung.notiz), false);
  }
  assert.equal((await sende({ fassung: erhalten.fassung, status: "erledigt", notiz: "" })).status, 200);
  const [fertig] = await liste();
  assert.equal(fertig.status, "erledigt");
  assert.equal((await sende({ fassung: eintrag.fassung, entfernen: true })).status, 409);
  assert.equal((await sende({ fassung: fertig.fassung, entfernen: true })).status, 200);
  assert.deepEqual(await liste(), []);
});

test("selections are bounded per assessment and advice follows only the matching member and context", async (t) => {
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "a@example.org");
  const user = (await leseMitglied(dienste, new Headers({ cookie })))!;
  const k = katalog();
  k.massnahmen = Array.from({ length: MAX_AUSWAHL + 1 }, (_, i) => ({ ...k.massnahmen[0], titel: `Aufgabe ${i}` }));
  const stand = beispielStand({ katalog: k });
  const erstelle = async () => {
    const b = await dienste.bewertungen.erstelle(user.id, stand);
    assert.ok(typeof b === "object");
    return b.id;
  };
  const id = await erstelle();
  const anderes = await erstelle();
  for (const [i, m] of k.massnahmen.entries()) {
    const r = await dienste.bewertungen.aendereFortschritt(user.id, id, { massnahme: auswahl(m, stand.kontext), status: "verworfen", notiz: "Privat" });
    if (i < MAX_AUSWAHL) assert.ok(Array.isArray(r));
    else assert.equal(r, "zu-viele");
  }
  const req = anfrage("/api/chat", { cookie, methode: "POST" });
  const kontext = stand.kontext;
  const massnahmenstand = async (req: Request, bewertungId: string, { ebene, ...kontext }: BewertungKontext) =>
    (await ladeGrundlage(req, { ...kontext, bewertungId, assessment: { antworten: {}, ebene } })).stand.daten;
  assert.match(await massnahmenstand(req, id, kontext), /Verworfen/);
  assert.match(await massnahmenstand(req, id, { ...kontext, vorgaben: "" }), /Verworfen/, "empty details count as none, as in the saved context");
  assert.equal(await massnahmenstand(req, id, { ...kontext, vorgaben: "Größe: 180" }), "");
  assert.equal(await massnahmenstand(req, anderes, kontext), "");
  assert.equal(await massnahmenstand(anfrage("/api/chat"), id, kontext), "");
  assert.equal(await massnahmenstand(anfrage("/api/chat", { cookie, origin: null }), id, kontext), "");
  const geaendert = { ...kontext, orgName: "Andere Kommune" };
  assert.equal(await massnahmenstand(req, id, geaendert), "");
  await dienste.bewertungen.aktualisiere(user.id, id, { ...stand, kontext: geaendert }, 1);
  assert.equal(await massnahmenstand(req, id, geaendert), "", "saving a new context cannot transfer previous progress");
  assert.equal((await dienste.bewertungen.fortschritt(user.id, id))?.length, MAX_AUSWAHL);
  assert.equal(await dienste.bewertungen.loesche(user.id, id), true);
  assert.equal(await dienste.bewertungen.fortschritt(user.id, id), null);
});
