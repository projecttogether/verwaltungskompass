import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as kiBericht } from "../src/app/api/bericht/route";
import { POST as bericht } from "../src/app/api/organisationen/bericht/route";
import { BERICHT_ANWEISUNGEN, berichtDaten, leseBerichtText, namentlicherBericht, type Bericht, type BerichtAuswahl } from "../src/lib/bericht";
import { readAdvicePrompt } from "../src/lib/beratung-prompt";
import { fasseEinheitenZusammen, werteAnonymAus } from "../src/lib/anonyme-auswertung";
import { einheit, freigabe, user, zugehoerigkeit } from "../src/lib/db/schema";
import { eindeutigeNamen, type OrgAktion } from "../src/lib/organisation";
import { berechneScore, FRAGEBOGEN_VERSION, FRAGEN } from "../src/lib/reifegrad-model";
import { katalog, setzeEnv } from "./fixtures";
import { anfrage, anmelden, beispielStand, testKonten } from "./konto-fixtures";

const voll = (wert: number) => Object.fromEntries(FRAGEN.map(f => [f.id, wert]));

async function kommune(t: TestContext, modus: "anonym" | "namentlich", mitglieder: Record<string, { einheit: string | null; antworten: Record<string, number> }>) {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const { dienste, mails } = konten;
  const cookie = await anmelden(dienste, mails, "leitung@example.org");
  const leitung = (await dienste.auth.api.getSession({ headers: new Headers({ cookie }) }))!.user;
  const tue = async (person: { id: string; email: string }, aktion: OrgAktion) => {
    const e = await dienste.organisationen.ausfuehren(person, aktion);
    assert.ok("id" in e, JSON.stringify(e));
    return e.id;
  };
  const id = await tue(leitung, { aktion: "erstellen", name: "Stadt Beispiel", modus });
  await tue(leitung, { aktion: "vorbereiten", id, kommune: "Beispielstadt", groesse: "180 Beschäftigte", struktur: "", vorhaben: "E-Akte" });
  const einheiten: Record<string, string> = {};
  for (const name of new Set(Object.values(mitglieder).flatMap(m => m.einheit ?? []))) {
    einheiten[name] = crypto.randomUUID();
    await dienste.db.insert(einheit).values({ id: einheiten[name], orgId: id, name, personen: 5 });
  }
  const bewertungen: Record<string, string> = {};
  for (const [name, m] of Object.entries(mitglieder)) {
    const person = { id: name, email: `${name}@example.org` };
    await dienste.db.insert(user).values({ ...person, name });
    await dienste.db.insert(zugehoerigkeit).values({ orgId: id, userId: name, einheitId: m.einheit && einheiten[m.einheit] });
    const b = await dienste.bewertungen.erstelle(name, beispielStand({ antworten: m.antworten, katalog: katalog("Privater Katalogtitel") }));
    assert.ok(typeof b === "object");
    bewertungen[name] = b.id;
    await tue(person, { aktion: "freigeben", id, modus, bewertung: b.id, revision: 1 });
  }
  const hole = async (auswahl: object, wer = cookie) => {
    const res = await bericht(anfrage("/api/organisationen/bericht", { cookie: wer, body: auswahl }));
    return { status: res.status, daten: await res.json() as Bericht };
  };
  return { ...konten, cookie, leitung, id, einheiten, bewertungen, hole };
}

test("a named report recomputes exactly the selected assessments and lists them", async t => {
  const antworten = { a: voll(4), b: { ...voll(1), f1: 4 }, c: { f1: 2, f7: 3 }, d: voll(0) };
  const k = await kommune(t, "namentlich", {
    a: { einheit: "Bauamt", antworten: antworten.a }, b: { einheit: "Bauamt", antworten: antworten.b },
    c: { einheit: null, antworten: antworten.c }, d: { einheit: "Bürgeramt", antworten: antworten.d },
  });
  const auswahl = (namen: string[]): BerichtAuswahl => ({ id: k.id, modus: "namentlich", bewertungen: namen.map(n => k.bewertungen[n]) });
  const { daten } = await k.hole(auswahl(["a", "b", "c", "a"]));
  assert.deepEqual(daten.bewertungen.map(b => b.email).sort(), ["a@example.org", "b@example.org", "c@example.org"], "d was not selected");
  for (const b of daten.bewertungen) {
    const score = berechneScore(antworten[b.email[0] as "a"]);
    assert.equal(b.werte![0].wert, score.prozent);
    for (const w of b.werte!.slice(1)) {
      const kat = Object.values(score.kategorieScores).find(s => s.label === w.label)!;
      assert.equal(w.wert, kat.beantwortet ? kat.prozent : null, "skipped topics have no value");
    }
  }
  const prozente = (namen: ("a" | "b" | "c")[]) => Math.round(namen.reduce((s, n) => s + berechneScore(antworten[n]).prozent, 0) / namen.length);
  assert.equal(daten.gesamt.werte[0].wert, prozente(["a", "b", "c"]));
  assert.deepEqual(daten.einheiten.map(e => [e.name, e.anzahl, e.werte[0].wert]), [["Bauamt", 2, prozente(["a", "b"])], ["Ohne Einheit", 1, prozente(["c"])]]);
  assert.deepEqual(daten.versionen, [{ version: FRAGEBOGEN_VERSION, anzahl: 3 }]);
  assert.doesNotMatch(JSON.stringify(daten), /Katalogtitel|antworten/);

  await k.dienste.organisationen.ausfuehren({ id: "a", email: "" }, { aktion: "zurueckziehen", id: k.id, bewertung: k.bewertungen.a });
  assert.equal((await k.hole(auswahl(["a", "b"]))).daten.fehlend, 1);
  assert.equal((await k.hole(auswahl(["a"]))).status, 404);
  assert.equal((await k.hole({ id: k.id, modus: "namentlich", bewertungen: [] })).status, 400);

  // Only the organisation's own admin, and only shares of this organisation.
  const fremd = await anmelden(k.dienste, k.mails, "fremd@example.org");
  assert.equal((await k.hole(auswahl(["b"]), fremd)).status, 404);
  const mitglied = await anmelden(k.dienste, k.mails, "b@example.org");
  assert.equal((await k.hole(auswahl(["b"]), mitglied)).status, 404);
  const fremder = (await k.dienste.auth.api.getSession({ headers: new Headers({ cookie: fremd }) }))!.user;
  const andere = await k.dienste.organisationen.ausfuehren(fremder, { aktion: "erstellen", name: "Andere", modus: "namentlich" });
  assert.ok("id" in andere);
  assert.equal((await k.hole({ id: andere.id, modus: "namentlich", bewertungen: [k.bewertungen.b] }, fremd)).status, 404);
  const ohne = await bericht(anfrage("/api/organisationen/bericht", { body: auswahl(["b"]) }));
  assert.equal(ohne.status, 401);
  const herkunft = await bericht(anfrage("/api/organisationen/bericht", { cookie: k.cookie, origin: "https://fremd.example", body: auswahl(["b"]) }));
  assert.equal(herkunft.status, 403);
});

test("another questionnaire version is listed but does not count", () => {
  const stand = { ebene: "gesamtverwaltung" as const, antworten: voll(4), fragebogenVersion: FRAGEBOGEN_VERSION };
  const f = { email: "a@example.org", einheit: null, geteiltAm: new Date() };
  const b = namentlicherBericht([{ ...f, id: "1", stand }, { ...f, id: "2", stand: { ...stand, antworten: voll(0), fragebogenVersion: FRAGEBOGEN_VERSION + 1 } }], eindeutigeNamen([]));
  assert.deepEqual([b.gesamt.anzahl, b.gesamt.werte[0].wert, b.bewertungen[1].werte], [1, 100, null]);
  assert.deepEqual(b.versionen.map(v => v.anzahl), [1, 1]);
});

test("an anonymous report covers only visible units and never a single assessment", async t => {
  const m = (einheit: string | null, wert: number) => ({ einheit, antworten: voll(wert) });
  const k = await kommune(t, "anonym", { a: m("Bauamt", 4), b: m("Bauamt", 4), c: m("Bauamt", 1), d: m("Bürgeramt", 0), e: m("Bürgeramt", 0), f: m(null, 2), g: m(null, 2), h: m(null, 2), i: m(null, 4) });
  const { Bauamt, Bürgeramt } = k.einheiten;
  const auswahl = (einheiten: (string | null)[]) => ({ id: k.id, modus: "anonym", einheiten });
  const { daten } = await k.hole(auswahl([Bauamt, Bürgeramt, null]));
  assert.deepEqual(daten.einheiten.map(e => [e.name, e.anzahl, e.werte[0].wert]), [["Bauamt", 3, 75], ["Ohne Einheit", 3, 50]]);
  assert.equal(daten.gesamt.werte[0].wert, 63);
  assert.deepEqual(daten.bewertungen, []);
  assert.doesNotMatch(JSON.stringify(daten), /@|Bürgeramt|antworten|geteiltAm/);
  const ansicht = (await k.dienste.organisationen.ansicht(k.leitung.id, k.id))!.leitung!;
  assert.deepEqual(daten.gesamt.werte, ansicht.werte!.gesamt, "the report says the same as the dashboard");

  // A hidden unit, a unit of others and an unknown one look the same.
  const verdeckt = await k.hole(auswahl([Bürgeramt]));
  assert.deepEqual(verdeckt, await k.hole(auswahl([crypto.randomUUID()])));
  assert.equal(verdeckt.status, 404);
  assert.deepEqual((await k.hole(auswahl([Bauamt, Bürgeramt]))).daten.gesamt.werte, (await k.hole(auswahl([Bauamt]))).daten.gesamt.werte);

  // No way to filter by person or period, and no named report of an anonymous organisation.
  for (const zusatz of [{ bewertungen: [k.bewertungen.a] }, { von: "2026-01-01" }, { person: "a" }]) {
    assert.equal((await k.hole({ ...auswahl([Bauamt]), ...zusatz })).status, 400);
  }
  assert.equal((await k.hole({ id: k.id, modus: "namentlich", bewertungen: [k.bewertungen.a] })).status, 404);

  await k.dienste.organisationen.ausfuehren(k.leitung, { aktion: "namentlichWerden", id: k.id });
  assert.equal((await k.hole({ id: k.id, modus: "namentlich", bewertungen: Object.values(k.bewertungen) })).status, 404, "earlier contributions stay hidden after the change");
  assert.deepEqual(await k.dienste.db.select().from(freigabe), []);
});

test("combining units says nothing beyond the units themselves", () => {
  const einheit = (name: string, wert: number, anzahl: number) => ({ einheit: name, anzahl, werte: ["Gesamt", ..."12345"].map(label => ({ label, wert })) });
  const [a, b, c] = [einheit("a", 33, 3), einheit("b", 50, 6), einheit("c", 90, 3)];
  // Every combination follows from the shown, rounded values, so comparing them adds no digit.
  for (const teil of [[a], [a, b], [b, c], [a, b, c]]) {
    const summe = teil.reduce((s, e) => s + e.anzahl, 0);
    assert.equal(fasseEinheitenZusammen(teil)![1].wert, Math.round(teil.reduce((s, e) => s + e.werte[1].wert * e.anzahl, 0) / summe));
  }
  assert.equal(fasseEinheitenZusammen([]), null);
});

test("neither the total nor the order of units tells who skipped a topic or withdrew", () => {
  const beitrag = (einheit: string, i: number, antworten: Record<string, number>) => ({ bewertungId: `${einheit}${i}`, einheit, stand: { ebene: "gesamtverwaltung" as const, fragebogenVersion: FRAGEBOGEN_VERSION, antworten } });
  const rechne = (b: ReturnType<typeof beitrag>[]) => { let nr = 0; const { gesamt, einheiten } = werteAnonymAus(b, [], () => `g${++nr}`); return { gesamt, einheiten }; };
  const ohneThema = Object.fromEntries(Object.entries(voll(4)).filter(([frage]) => !["f1", "f2", "f3"].includes(frage)));
  const b = [0, 1, 2].map(i => beitrag("b", i, voll(0)));
  const alle = [0, 1, 2, 3, 4, 5].map(i => beitrag("a", i, voll(4)));
  const teils = alle.map((x, i) => i < 3 ? x : beitrag("a", i, ohneThema));
  assert.deepEqual(rechne([...alle, ...b]), rechne([...teils, ...b]), "same shown units, same total");
  assert.deepEqual(rechne([beitrag("b", 9, voll(2)), ...alle, ...b.slice(0, 3)]).einheiten.map(e => e.einheit), ["a", "b"]);
  assert.deepEqual(rechne([...alle, ...b]).einheiten.map(e => e.einheit), ["a", "b"]);
});

test("units with the same name keep their own values", () => {
  const namen = eindeutigeNamen([{ id: "1", name: "Bauamt", entfernt: false }, { id: "2", name: "Bauamt", entfernt: false }, { id: "3", name: "Bauamt (2)", entfernt: false }, { id: "4", name: "Ohne Einheit", entfernt: false }, { id: "5", name: "Bauamt", entfernt: true }]);
  assert.deepEqual(namen.map(n => n.name), ["Bauamt", "Bauamt (2)", "Bauamt (2) (2)", "Ohne Einheit (2)", "Bauamt (entfernt)", "Ohne Einheit"]);
  const f = (einheit: string | null, wert: number) => ({ id: String(wert), email: "a@example.org", einheit, geteiltAm: new Date(), stand: { ebene: "gesamtverwaltung" as const, antworten: voll(wert), fragebogenVersion: FRAGEBOGEN_VERSION } });
  assert.deepEqual(namentlicherBericht([f("1", 4), f("2", 0), f("4", 1), f(null, 2)], namen).einheiten.map(e => [e.name, e.werte[0].wert]),
    [["Bauamt", 100], ["Bauamt (2)", 0], ["Ohne Einheit", 50], ["Ohne Einheit (2)", 25]]);
});

const kiAntwort = (ueberschreiben: object = {}) => JSON.stringify({
  gemeinsamkeiten: ["Alle Einheiten arbeiten an klaren Zielen.", "Der Mittelwert liegt bei 63 %."], unterschiede: ["Das Bauamt ist weiter."],
  massnahmen: katalog("Gemeinsames Ziel festlegen").massnahmen, ...ueberschreiben,
});

test("the AI gets only computed averages of the selection and returns text without scores", async t => {
  const m = (einheit: string | null, wert: number) => ({ einheit, antworten: voll(wert) });
  const k = await kommune(t, "namentlich", { a: m("Bauamt", 4), b: m("Bürgeramt", 1), c: m("Geheimamt", 0) });
  const captured: { system: { text: string; cache_control?: unknown }[]; messages: { content: string }[] }[] = [];
  const [massnahme] = katalog("Gemeinsames Ziel festlegen").massnahmen;
  let antwort = kiAntwort({ massnahmen: [{ ...massnahme, hinweise: ["einkauf", "erfunden"] }] });
  const server = createServer((req, res) => {
    let roh = "";
    req.on("data", d => { roh += d; });
    req.on("end", () => {
      captured.push(JSON.parse(roh));
      const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(sse("message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
        + sse("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })
        + sse("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: antwort } })
        + sse("content_block_stop", { type: "content_block_stop", index: 0 })
        + sse("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } })
        + sse("message_stop", { type: "message_stop" }));
    });
  });
  await new Promise<void>(fertig => server.listen(0, "127.0.0.1", fertig));
  t.after(() => new Promise(fertig => server.close(fertig)));
  setzeEnv(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "test", AI_MODEL: "test", AI_PROVIDER: "anthropic" });
  t.mock.method(console, "info", () => {});
  t.mock.method(console, "error", () => {});
  const auswahl = { id: k.id, modus: "namentlich", bewertungen: [k.bewertungen.a, k.bewertungen.b] };
  const frage = (cookie: string | undefined, body: object = auswahl) => kiBericht(new NextRequest(anfrage("/api/bericht", { cookie, body })));

  const res = await frage(k.cookie);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { bericht, text } = await res.json();
  assert.deepEqual(bericht.gesamt.anzahl, 2, "the page shows the numbers the text was written for");
  assert.deepEqual(text.gemeinsamkeiten, ["Alle Einheiten arbeiten an klaren Zielen."], "a score in the model's words is dropped");
  assert.equal(text.katalog.massnahmen[0].titel, "Gemeinsames Ziel festlegen");
  assert.deepEqual(text.katalog.massnahmen[0].hinweise.map((h: { id: string }) => h.id), ["einkauf"]);
  const [gemeinsam, anweisungen] = captured[0].system;
  assert.equal(gemeinsam.text, readAdvicePrompt());
  assert.deepEqual(gemeinsam.cache_control, { type: "ephemeral" });
  assert.ok(anweisungen.text.includes(BERICHT_ANWEISUNGEN));
  const nachricht = captured[0].messages[0].content;
  assert.match(nachricht, /"name":"Bauamt","bewertungen":1,"prozent":\{"Gesamt":100/);
  assert.match(nachricht, /180 Beschäftigte/);
  assert.match(nachricht, /Liste der Prüfhinweise[^\n]*\n\[\{"id":"einkauf"/);
  const alles = JSON.stringify(captured[0]);
  for (const geheim of ["@example.org", "Geheimamt", "Katalogtitel", ...Object.values(k.bewertungen), k.id]) assert.ok(!alles.includes(geheim), geheim);
  assert.doesNotMatch(anweisungen.text, /Beispielstadt|180 Beschäftigte|Bauamt/, "names from the admin are data");

  const fremd = await anmelden(k.dienste, k.mails, "fremd@example.org");
  assert.equal((await frage(fremd)).status, 404);
  assert.equal((await frage(undefined)).status, 401);
  assert.equal((await frage(k.cookie, { ...auswahl, gesamt: 99 })).status, 400, "the browser cannot supply numbers");
  assert.equal(captured.length, 1, "refused requests never reach the provider");

  // Nothing to compare: the report still lists the assessment, but the AI is not asked.
  await k.dienste.db.update(freigabe).set({ stand: { ebene: "gesamtverwaltung", antworten: voll(1), fragebogenVersion: FRAGEBOGEN_VERSION + 1 } }).where(eq(freigabe.bewertungId, k.bewertungen.c));
  const alt = { ...auswahl, bewertungen: [k.bewertungen.c] };
  assert.deepEqual([(await k.hole(alt)).daten.bewertungen.length, (await frage(k.cookie, alt)).status, captured.length], [1, 404, 1]);

  antwort = kiAntwort({ massnahmen: [] });
  assert.equal((await frage(k.cookie)).status, 500);
});

test("addresses typed into names or details never reach the AI", () => {
  const teil = { name: "Bauamt <chef@example.org>", anzahl: 1, werte: [] };
  const b = { organisation: "Stadt info@example.org", gesamt: teil, einheiten: [teil] } as unknown as Bericht;
  const text = berichtDaten(b, { kommune: "Beispielstadt", groesse: "180", struktur: "Kontakt:\nmax.muster@amt.example.org, Zimmer 3", vorhaben: "" });
  assert.doesNotMatch(text, /@/);
  assert.match(JSON.parse(text.split("\n")[1]).angaben.struktur, /^Kontakt:\n\[E-Mail-Adresse entfernt\], Zimmer 3$/);
});

test("measures and sentences with scores are dropped, ordinary numbers stay", () => {
  const [m] = katalog("Gemeinsames Ziel festlegen").massnahmen;
  const fremd = { ...m, verantwortung: "fremd" as const, wer: "Amtsleitung", eigener_beitrag: "Vorschlag schreiben" };
  const titel = (massnahmen: object[]) => leseBerichtText(kiAntwort({ massnahmen }), "Stadt").katalog.massnahmen.map(x => x.titel);
  for (const wert of ["Reifegradstufe 4", "32 von 60", "9/12 im Bereich Personal", "Stufe zwei", "Reifegrad von 50", "Durchschnitt liegt bei 47", "40 Punkte", "fünfzig Prozent", "12 von maximal 16", "Reifegradstufe fünf", "72/100 im Bereich Führung", "Durchschnittswert von 47"]) {
    for (const feld of ["titel", "beschreibung", "wer", "eigener_beitrag"]) {
      assert.deepEqual(titel([m, { ...fremd, titel: "Zweite Maßnahme", [feld]: `Bei ${wert} ansetzen` }]), [m.titel], `${feld}: ${wert}`);
    }
    assert.deepEqual(leseBerichtText(kiAntwort({ unterschiede: [`Das Bauamt hat ${wert}.`] }), "Stadt").unterschiede, [], wert);
  }
  assert.equal(titel([m, { ...fremd, titel: "60-minütiger Termin mit 3 Ämtern bis 2027" }]).length, 2);
  for (const text of ["durchschnittlich 15 Minuten", "im Durchschnitt von 15 Minuten", "Fünfte Ausbaustufe, fünf Ämter"]) {
    assert.equal(titel([m, { ...fremd, titel: "Zweite Maßnahme", beschreibung: `Planen Sie ${text} ein.` }]).length, 2, text);
  }
});

test("a reply without usable text is rejected", () => {
  assert.throws(() => leseBerichtText(kiAntwort({ gemeinsamkeiten: ["Im Mittel 40 Prozent."] }), "Stadt"));
  assert.throws(() => leseBerichtText("Kein JSON", "Stadt"));
  assert.deepEqual(leseBerichtText(kiAntwort({ unterschiede: undefined }), "Stadt").unterschiede, []);
});
