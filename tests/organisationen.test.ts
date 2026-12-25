import test from "node:test";
import assert from "node:assert/strict";
import { anfrage, anmelden, beispielStand, testKonten } from "./konto-fixtures";
import { katalog } from "./fixtures";
import { POST } from "../src/app/api/organisationen/route";
import { leseMitglied } from "../src/lib/konto-dienste";
import { anonymeGruppe, freigabe, user, zugehoerigkeit } from "../src/lib/db/schema";
import { FRAGEBOGEN_VERSION } from "../src/lib/reifegrad-model";

test("organisations bind invitations to their recipient and expose only explicitly shared snapshots", async t => {
  let zeit = Date.now();
  const { dienste, mails, schliessen } = await testKonten({ jetzt: () => new Date(zeit) });
  t.after(schliessen);
  const org = dienste.organisationen;
  async function person(email: string) {
    const cookie = await anmelden(dienste, mails, email);
    const { id } = (await leseMitglied(dienste, new Headers({ cookie })))!;
    const aktion = async (body: object, status = 200, origin?: string) => {
      const res = await POST(anfrage("/api/organisationen", { cookie, origin, body }));
      const daten = await res.json();
      assert.equal(res.status, status, JSON.stringify(daten));
      return daten;
    };
    return { email, id, aktion };
  }
  const admin = await person("admin@example.org");
  const anna = await person("anna@example.org");
  const ben = await person("ben@example.org");
  const clara = await person("clara@example.org");
  const dora = await person("dora@example.org");
  const erstellen = { aktion: "erstellen", name: "Kommune" };
  assert.equal((await POST(anfrage("/api/organisationen", { body: erstellen }))).status, 401);
  await admin.aktion(erstellen, 403, "https://fremd.example");
  await admin.aktion(erstellen, 400);
  const modus = "namentlich";
  const { id } = await admin.aktion({ ...erstellen, modus });
  assert.equal((await org.liste(admin.id))[0].admin, true);
  assert.equal(await org.ansicht(anna.id, id), null);
  const einladen = async (id: string, email: string) => {
    await admin.aktion({ aktion: "einladen", id, email });
    const link = mails.at(-1)!;
    assert.equal(link.an, email);
    const einladung = link.text.match(/einladung\/([a-f0-9-]+)/)?.[1];
    assert.ok(einladung);
    return { aktion: "beitreten", einladung, modus: (await org.einladung(email, einladung))!.modus };
  };
  const abgelaufen = await einladen(id, anna.email);
  zeit += 7 * 86400_000;
  assert.equal(await org.einladung(anna.email, abgelaufen.einladung), undefined);
  await anna.aktion(abgelaufen, 400);
  const ersetzt = await einladen(id, anna.email);
  const ticket = await einladen(id, anna.email);
  await anna.aktion(ersetzt, 400);
  await ben.aktion(ticket, 400);
  assert.equal((await org.einladung(anna.email, ticket.einladung))?.modus, modus);
  await anna.aktion({ ...ticket, modus: "anonym" }, 400);
  await anna.aktion(ticket);
  await anna.aktion(ticket, 400);
  await anna.aktion({ aktion: "einladen", id, email: ben.email }, 400);
  await anna.aktion({ aktion: "aufloesen", id }, 400);
  await admin.aktion({ aktion: "austreten", id }, 400);
  const stand = beispielStand({ nachrichten: [{ role: "user", content: "Geheimer Chat" }], katalog: katalog() });
  const start = await dienste.bewertungen.erstelle(anna.id, stand);
  assert.ok(typeof start === "object");
  const teilen = { aktion: "freigeben", id, modus, bewertung: start.id, revision: 1 };
  await admin.aktion(teilen, 400);
  await anna.aktion({ ...teilen, modus: "anonym" }, 400);
  await anna.aktion({ ...teilen, revision: 2 }, 400);
  await anna.aktion({ ...teilen, stand }, 400);
  assert.deepEqual((await org.ansicht(admin.id, id))?.freigaben, []);
  const alt = await dienste.bewertungen.erstelle(anna.id, { ...stand, fragebogenVersion: FRAGEBOGEN_VERSION + 1 });
  assert.ok(typeof alt === "object");
  await anna.aktion({ ...teilen, bewertung: alt.id }, 400);
  await anna.aktion(teilen);
  await dienste.bewertungen.aktualisiere(anna.id, start.id, beispielStand({ antworten: { f1: 0 } }), 1);
  const teil = await org.freigabe(admin.id, id, start.id);
  assert.equal(teil.email, anna.email);
  assert.deepEqual(teil.stand, { ebene: stand.kontext.ebene, antworten: stand.antworten, fragebogenVersion: FRAGEBOGEN_VERSION });
  assert.deepEqual(teil.katalog, stand.katalog);
  assert.doesNotMatch(JSON.stringify(teil), /Geheimer Chat|fortschritt|material|notiz|prozent/i);
  await ben.aktion(await einladen(id, ben.email));
  assert.deepEqual((await org.ansicht(ben.id, id))?.freigaben, []);
  assert.equal(await org.freigabe(ben.id, id, start.id), undefined);
  const zurueck = { aktion: "zurueckziehen", id, bewertung: start.id };
  await ben.aktion(zurueck, 400);
  await anna.aktion(zurueck);
  assert.equal(await org.freigabe(admin.id, id, start.id), undefined);
  await anna.aktion({ ...teilen, revision: 2 });
  await anna.aktion({ aktion: "austreten", id });
  assert.equal(await org.freigabe(admin.id, id, start.id), undefined);
  assert.ok(await dienste.bewertungen.lade(anna.id, start.id));

  const anonym = (await admin.aktion({ ...erstellen, modus: "anonym" })).id;
  const beitrag = async (wer: typeof anna, f1: number, mehrere = false) => {
    await wer.aktion(await einladen(anonym, wer.email));
    const b = await dienste.bewertungen.erstelle(wer.id, { ...stand, antworten: mehrere ? { f1, f7: 4 } : { f1 } });
    assert.ok(typeof b === "object");
    zeit += 1000;
    await wer.aktion({ ...teilen, id: anonym, bewertung: b.id, modus: "anonym" });
    return b.id;
  };
  const a = await beitrag(anna, 4, true);
  await anna.aktion({ ...teilen, id: anonym, modus: "anonym", revision: 2 }, 400);
  await beitrag(ben, 2, true);
  assert.equal((await org.ansicht(admin.id, anonym))?.werte, null);
  const c = await beitrag(clara, 0);
  const sicht = await org.ansicht(admin.id, anonym);
  assert.equal(sicht?.werte?.find(w => w.label === "Strategie und Wirkung")?.wert, 50);
  assert.equal(sicht?.werte?.find(w => w.label === "Personal")?.wert, null);
  assert.doesNotMatch(JSON.stringify(sicht), /@|antworten|Lernzeit|Geheimer Chat/);
  const d = await beitrag(dora, 0, true);
  assert.deepEqual((await org.ansicht(admin.id, anonym))?.werte?.[0], sicht?.werte?.[0], "a fourth contribution stays hidden");
  await dora.aktion({ aktion: "zurueckziehen", id: anonym, bewertung: d });
  assert.equal(await org.freigabe(admin.id, anonym, a), undefined);
  assert.equal(await org.freigabe(admin.id, id, a), undefined);
  assert.ok((await dienste.db.select().from(freigabe)).every(f => f.katalog === null));
  await dienste.bewertungen.loesche(clara.id, c);
  assert.equal((await org.ansicht(admin.id, anonym))?.werte, null);
  await dienste.konten.beantrageLoeschung(anna.id);
  assert.equal((await org.ansicht(anna.id, anonym))?.eigeneFreigaben.length, 0);
  const verzoegert = await org.ausfuehren(anna, { aktion: "freigeben", id: anonym, modus: "anonym", bewertung: a, revision: 1 });
  assert.ok("fehler" in verzoegert);
  await admin.aktion({ aktion: "aufloesen", id: anonym });
  assert.deepEqual(await dienste.db.select().from(freigabe), []);
});

test("a change to named mode deletes anonymous contributions and never names them", async t => {
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const org = dienste.organisationen;
  const personen = await Promise.all(["leitung", "a", "b", "c", "d"].map(async name => {
    const email = `${name}@example.org`;
    const [neu] = await dienste.db.insert(user).values({ id: name, name, email }).returning();
    return neu;
  }));
  const [leitung, ...mitglieder] = personen;
  const erstellt = async (modus: "anonym" | "namentlich") => {
    const o = await org.ausfuehren(leitung, { aktion: "erstellen", name: "Kommune", modus });
    assert.ok("id" in o);
    for (const m of mitglieder) {
      await org.ausfuehren(leitung, { aktion: "einladen", id: o.id, email: m.email });
      const einladung = mails.at(-1)!.text.match(/einladung\/([a-f0-9-]+)/)![1];
      assert.deepEqual(await org.ausfuehren(m, { aktion: "beitreten", einladung, modus }), o);
    }
    return o.id;
  };
  const id = await erstellt("anonym");
  const bewertungen = await Promise.all(personen.map(async p => {
    const b = await dienste.bewertungen.erstelle(p.id, beispielStand());
    assert.ok(typeof b === "object");
    return b.id;
  }));
  const teile = (i: number, modus: "anonym" | "namentlich", ziel = id, bewertung = bewertungen[i]) =>
    org.ausfuehren(personen[i], { aktion: "freigeben", id: ziel, modus, bewertung, revision: 1 });
  const ok = async (ergebnis: ReturnType<typeof teile>) => assert.ok("id" in await ergebnis, JSON.stringify(await ergebnis));
  const abgelehnt = async (ergebnis: ReturnType<typeof teile>, text: RegExp) => {
    const e = await ergebnis;
    assert.ok("fehler" in e);
    assert.match(e.fehler, text);
  };

  await abgelehnt(teile(0, "anonym"), /Organisationsleitung/);
  for (const i of [1, 2, 3, 4]) await ok(teile(i, "anonym"));
  assert.ok((await org.ansicht("leitung", id))?.werte);

  // Two averages with overlapping members, or an average and a named assessment, could be subtracted.
  const zweite = await erstellt("anonym");
  await abgelehnt(teile(1, "anonym", zweite), /andere Organisation/);
  const benannt = await erstellt("namentlich");
  for (const i of [1, 4]) await abgelehnt(teile(i, "namentlich", benannt), /bereits anonym/);

  const wechsel = { aktion: "namentlichWerden", id } as const;
  assert.ok("fehler" in await org.ausfuehren(mitglieder[0], wechsel), "only the admin can switch");
  assert.deepEqual(await org.ausfuehren(leitung, wechsel), { id });
  assert.ok("fehler" in await org.ausfuehren(leitung, wechsel), "there is no way back");
  const sicht = await org.ansicht("leitung", id);
  assert.equal(sicht?.org.modus, "namentlich");
  assert.deepEqual([sicht?.werte, sicht?.freigaben], [null, []]);
  for (const b of bewertungen) assert.equal(await org.freigabe("leitung", id, b), undefined);
  assert.deepEqual(await dienste.db.select().from(freigabe), []);
  assert.ok(await dienste.bewertungen.lade("a", bewertungen[1]), "members keep their assessments");

  await abgelehnt(teile(1, "anonym"), /Sichtbarkeit/);
  for (const i of [1, 4]) await abgelehnt(teile(i, "namentlich"), /bereits anonym/);
  await org.ausfuehren(leitung, { aktion: "aufloesen", id });
  await abgelehnt(teile(1, "namentlich", benannt), /bereits anonym/);
  const neu = await dienste.bewertungen.erstelle("a", beispielStand());
  assert.ok(typeof neu === "object");
  await ok(teile(1, "namentlich", benannt, neu.id));
  assert.equal((await org.ansicht("leitung", benannt))?.freigaben.length, 1);

  await dienste.bewertungen.loesche("a", bewertungen[1]);
  assert.ok(!(await dienste.db.select().from(anonymeGruppe)).some(z => z.bewertungId === bewertungen[1]));
});

test("a contribution that was withdrawn and shared again does not restore the old average", async t => {
  const { dienste, schliessen } = await testKonten();
  t.after(schliessen);
  const org = dienste.organisationen;
  const namen = ["leitung", "a", "b", "c", "d", "e", "f"];
  await dienste.db.insert(user).values(namen.map(name => ({ id: name, name, email: `${name}@example.org` })));
  const o = await org.ausfuehren({ id: "leitung", email: "" }, { aktion: "erstellen", name: "Kommune", modus: "anonym" });
  assert.ok("id" in o);
  await dienste.db.insert(zugehoerigkeit).values(namen.slice(1).map(userId => ({ orgId: o.id, userId })));
  const beitrag = async (name: string, f1: number) => {
    const b = await dienste.bewertungen.erstelle(name, beispielStand({ antworten: { f1 } }));
    assert.ok(typeof b === "object");
    const daten = { id: o.id, bewertung: b.id };
    const teilen = (revision: number) => org.ausfuehren({ id: name, email: "" }, { aktion: "freigeben", modus: "anonym", revision, ...daten });
    assert.ok("id" in await teilen(1));
    return { id: b.id, teilen, zurueck: () => org.ausfuehren({ id: name, email: "" }, { aktion: "zurueckziehen", ...daten }) };
  };
  const strategie = async () => (await org.ansicht("leitung", o.id))?.werte?.find(w => w.label === "Strategie und Wirkung")?.wert ?? null;
  await beitrag("a", 4);
  await beitrag("b", 2);
  const c = await beitrag("c", 0);
  assert.equal(await strategie(), 50);
  await c.zurueck();
  assert.equal(await strategie(), null);
  await dienste.bewertungen.aktualisiere("c", c.id, beispielStand({ antworten: { f1: 4 } }), 1);
  assert.ok("id" in await c.teilen(2));
  assert.equal(await strategie(), null, "the change of one member stays hidden");
  await beitrag("d", 0);
  await beitrag("e", 0);
  assert.equal(await strategie(), null, "two new contributions are not enough");
  await beitrag("f", 0);
  assert.equal(await strategie(), 42, "all six count once three are new");
});
