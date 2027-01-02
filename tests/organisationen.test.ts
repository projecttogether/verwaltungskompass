import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";
import { anfrage, anmelden, beispielStand, testKonten } from "./konto-fixtures";
import { katalog } from "./fixtures";
import { POST } from "../src/app/api/organisationen/route";
import { leseMitglied } from "../src/lib/konto-dienste";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { MAX_SPEICHER_PRO_KONTO } from "../src/lib/bewertungen";
import { erstelleOrganisationen } from "../src/lib/organisationen";
import { anonymeGruppe, freigabe, schema, user, zugehoerigkeit } from "../src/lib/db/schema";
import { LINK_TAGE } from "../src/lib/organisation";
import { FRAGEBOGEN_VERSION, KATEGORIEN } from "../src/lib/reifegrad-model";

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
  assert.deepEqual((await org.ansicht(admin.id, id))?.leitung?.freigaben, []);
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
  assert.equal((await org.ansicht(ben.id, id))?.leitung, null);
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
  assert.equal((await org.ansicht(admin.id, anonym))?.leitung?.werte?.gesamt, null);
  const c = await beitrag(clara, 0);
  const sicht = await org.ansicht(admin.id, anonym);
  assert.equal(sicht?.leitung?.werte?.gesamt?.find(w => w.label === "Strategie und Wirkung")?.wert, 50);
  assert.equal(sicht?.leitung?.werte?.gesamt?.find(w => w.label === "Personal")?.wert, null);
  assert.doesNotMatch(JSON.stringify(sicht), /@|antworten|Lernzeit|Geheimer Chat/);
  const d = await beitrag(dora, 0, true);
  assert.deepEqual((await org.ansicht(admin.id, anonym))?.leitung?.werte?.gesamt?.[1], sicht?.leitung?.werte?.gesamt?.[1], "a fourth contribution stays hidden");
  await dora.aktion({ aktion: "zurueckziehen", id: anonym, bewertung: d });
  assert.equal(await org.freigabe(admin.id, anonym, a), undefined);
  assert.equal(await org.freigabe(admin.id, id, a), undefined);
  assert.ok((await dienste.db.select().from(freigabe)).every(f => f.katalog === null));
  await dienste.bewertungen.loesche(clara.id, c);
  assert.equal((await org.ansicht(admin.id, anonym))?.leitung?.werte?.gesamt, null);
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
  assert.ok((await org.ansicht("leitung", id))?.leitung?.werte?.gesamt);

  // Two averages with overlapping members, or an average and a named assessment, could be subtracted.
  const zweite = await erstellt("anonym");
  await abgelehnt(teile(1, "anonym", zweite), /andere Auswertung/);
  const benannt = await erstellt("namentlich");
  for (const i of [1, 4]) await abgelehnt(teile(i, "namentlich", benannt), /bereits anonym/);

  const wechsel = { aktion: "namentlichWerden", id } as const;
  assert.ok("fehler" in await org.ausfuehren(mitglieder[0], wechsel), "only the admin can switch");
  assert.deepEqual(await org.ausfuehren(leitung, wechsel), { id });
  assert.ok("fehler" in await org.ausfuehren(leitung, wechsel), "there is no way back");
  const sicht = await org.ansicht("leitung", id);
  assert.equal(sicht?.org.modus, "namentlich");
  assert.deepEqual([sicht?.leitung?.werte, sicht?.leitung?.freigaben], [null, []]);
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
  assert.equal((await org.ansicht("leitung", benannt))?.leitung?.freigaben.length, 1);

  await dienste.bewertungen.loesche("a", bewertungen[1]);
  assert.ok(!(await dienste.db.select().from(anonymeGruppe)).some(z => z.bewertungId === bewertungen[1]));
});

test("answers known by name never enter an average, not even after a withdrawal", async t => {
  const { dienste, schliessen } = await testKonten();
  t.after(schliessen);
  const org = dienste.organisationen;
  const namen = ["leitung", "a", "b", "c", "d"];
  await dienste.db.insert(user).values(namen.map(name => ({ id: name, name, email: `${name}@example.org` })));
  const gruende = async (modus: "anonym" | "namentlich") => {
    const o = await org.ausfuehren({ id: "leitung", email: "" }, { aktion: "erstellen", name: "Kommune", modus });
    assert.ok("id" in o);
    await dienste.db.insert(zugehoerigkeit).values(namen.slice(1).map(userId => ({ orgId: o.id, userId })));
    return { id: o.id, modus };
  };
  const [anonym, namentlich] = [await gruende("anonym"), await gruende("namentlich")];
  const neu = async (name: string) => {
    const b = await dienste.bewertungen.erstelle(name, beispielStand());
    assert.ok(typeof b === "object");
    return b.id;
  };
  const teile = (name: string, bewertung: string, { id, modus }: typeof anonym) =>
    org.ausfuehren({ id: name, email: "" }, { aktion: "freigeben", id, modus, bewertung, revision: 1 });
  const zurueck = (name: string, bewertung: string, { id }: typeof anonym) =>
    org.ausfuehren({ id: name, email: "" }, { aktion: "zurueckziehen", id, bewertung });
  const werte = async () => (await org.ansicht("leitung", anonym.id))?.leitung?.werte?.gesamt;

  const benannt = await neu("a");
  assert.ok("id" in await teile("a", benannt, namentlich));
  assert.ok("id" in await zurueck("a", benannt, namentlich));
  assert.ok("fehler" in await teile("a", benannt, anonym));

  const [a, b, c, d] = [await neu("a"), await neu("b"), await neu("c"), await neu("d")];
  for (const [name, id] of [["a", a], ["b", b], ["c", c]]) assert.ok("id" in await teile(name, id, anonym));
  assert.ok(await werte());
  await zurueck("c", c, anonym);
  assert.equal(await werte(), null);
  // Shared again, the group would be complete once more and show what c changed in between.
  assert.ok("fehler" in await teile("c", c, anonym));
  assert.ok("id" in await teile("d", d, anonym));
  assert.ok("id" in await teile("c", await neu("c"), anonym));
  assert.equal(await werte(), null, "a and b do not count again with two new contributions");
});

test("the migration keeps earlier anonymous contributions out of new averages", async t => {
  const client = new PGlite();
  t.after(() => client.close());
  const sql = (datei: string) => readFileSync(new URL(`../drizzle/${datei}.sql`, import.meta.url), "utf8").replaceAll("--> statement-breakpoint", "");
  for (const datei of ["0000_mitgliederbereich", "0001_kommunal_cache", "0002_einwilligung", "0003_nutzung", "0004_massnahmenfortschritt", "0005_wiederholung", "0006_organisationen"]) await client.exec(sql(datei));
  await client.exec(`
    insert into "user" (id, name, email) values ('l', 'l', 'l@example.org'), ('a', 'a', 'a@example.org');
    insert into organisation values ('anonym', 'A', 'anonym', 'l'), ('offen', 'B', 'namentlich', 'l');
    insert into zugehoerigkeit values ('anonym', 'a'), ('offen', 'a');
    insert into bewertung (id, user_id, stand) values ('b1', 'a', '{}'), ('b2', 'a', '{}'), ('b3', 'a', '{}'), ('b4', 'a', '{}');
    insert into freigabe values ('anonym', 'a', 'b1', '{}', null, now()), ('offen', 'a', 'b2', '{}', null, now()), ('anonym', 'a', 'b3', '{}', null, now()), ('offen', 'a', 'b3', '{}', null, now());`);
  await client.exec(sql("0007_anonyme_gruppen"));
  const bindungen = await client.query("select id, bindung from bewertung order by id");
  assert.deepEqual(bindungen.rows, [{ id: "b1", bindung: "anonym" }, { id: "b2", bindung: "namentlich" }, { id: "b3", bindung: "anonym" }, { id: "b4", bindung: null }]);
  const alte = await client.query<{ bewertung_id: string; kategorie: string }>("select * from anonyme_gruppe where gruppe = 'alt'");
  assert.deepEqual([...new Set(alte.rows.map(z => z.bewertung_id))].sort(), ["b1", "b3"]);
  assert.deepEqual(new Set(alte.rows.map(z => z.kategorie)), new Set(Object.keys(KATEGORIEN)));
  // Only the contribution itself is marked, not other shares of the member.
  const org = erstelleOrganisationen({ db: drizzle(client, { schema }), mail: { async sende() {} }, baseURL: "http://localhost" });
  const zaehlt = async (id: string) => Object.fromEntries((await org.ansicht("a", id))!.eigeneFreigaben.map(f => [f.id, f.zaehlt]));
  assert.deepEqual(await zaehlt("anonym"), { b1: false, b3: false });
  assert.deepEqual(await zaehlt("offen"), { b2: true, b3: true });
});

test("units have their own links, prepared details and averages", async t => {
  let zeit = Date.now();
  const { dienste, mails, schliessen } = await testKonten({ jetzt: () => new Date(zeit) });
  t.after(schliessen);
  const org = dienste.organisationen;
  const namen = ["leitung", "fremd", "a", "b", "c", "d"];
  await dienste.db.insert(user).values(namen.map(name => ({ id: name, name, email: `${name}@example.org` })));
  const als = (name: string) => ({ id: name, email: `${name}@example.org` });
  const ok = async (name: string, aktion: Parameters<typeof org.ausfuehren>[1]) => {
    const e = await org.ausfuehren(als(name), aktion);
    assert.ok("id" in e, JSON.stringify(e));
    return e.id;
  };
  const abgelehnt = async (name: string, aktion: Parameters<typeof org.ausfuehren>[1]) => assert.ok("fehler" in await org.ausfuehren(als(name), aktion));
  const id = await ok("leitung", { aktion: "erstellen", name: "Kommune", modus: "anonym" });
  const fremde = await ok("fremd", { aktion: "erstellen", name: "Andere", modus: "namentlich" });
  for (const name of ["Bürgeramt", "Bauamt"]) await ok("leitung", { aktion: "einheitAnlegen", id, name, personen: 12 });
  const einheiten = async () => (await org.ansicht("leitung", id))!.leitung!.einheiten;
  const [bau, buerger] = (await einheiten()).map(e => e.id);

  // Only the organisation's own admin can prepare anything, and only for its own units.
  const angaben = { kommune: "Musterstadt", groesse: "180 Beschäftigte", struktur: "", vorhaben: "E-Akte" };
  await abgelehnt("fremd", { aktion: "vorbereiten", id, ...angaben });
  for (const wer of [{ name: "fremd", id }, { name: "fremd", id: fremde }]) {
    await abgelehnt(wer.name, { aktion: "linkErneuern", id: wer.id, einheit: bau });
    await abgelehnt(wer.name, { aktion: "einheitLoeschen", id: wer.id, einheit: bau });
  }
  await abgelehnt("fremd", { aktion: "einladen", id: fremde, email: "a@example.org", einheit: bau });
  await ok("leitung", { aktion: "vorbereiten", id, ...angaben });

  const link = async (einheit: string) => {
    await ok("leitung", { aktion: "linkErneuern", id, einheit });
    return (await einheiten()).find(e => e.id === einheit)!.link!;
  };
  const alt = await link(buerger);
  const neu = await link(buerger);
  assert.equal(await org.einladung(null, alt), undefined, "a new link replaces the old one");
  // The mode is visible before anyone signs in, but a personal invitation only to its recipient.
  assert.deepEqual(await org.einladung(null, neu), { id, name: "Kommune", modus: "anonym", einheit: "Bürgeramt" });
  await ok("leitung", { aktion: "einladen", id, email: "d@example.org", einheit: bau });
  const persoenlich = mails.at(-1)!.text.match(/einladung\/([a-f0-9-]+)/)![1];
  assert.equal(await org.einladung(null, persoenlich), undefined);
  assert.equal((await org.einladung("d@example.org", persoenlich))?.einheit, "Bauamt");

  await abgelehnt("a", { aktion: "beitreten", einladung: neu, modus: "namentlich" });
  for (const name of ["a", "b", "c"]) await ok(name, { aktion: "beitreten", einladung: neu, modus: "anonym" });
  await ok("d", { aktion: "beitreten", einladung: persoenlich, modus: "anonym" });
  assert.deepEqual(await org.vorbereitung("a", id), { id, name: "Kommune", modus: "anonym", einheit: "Bürgeramt", kommune: "Musterstadt", vorgaben: "Größe: 180 Beschäftigte\nLaufende Vorhaben: E-Akte" });
  assert.equal(await org.vorbereitung("fremd", id), null);
  assert.equal((await org.ansicht("a", id))?.leitung, null, "members see neither links nor averages");

  const bewertungen: Record<string, string> = {};
  for (const [i, name] of ["a", "b", "c", "d"].entries()) {
    const b = await dienste.bewertungen.erstelle(name, beispielStand({ antworten: { f1: i } }));
    assert.ok(typeof b === "object");
    bewertungen[name] = b.id;
    await ok(name, { aktion: "freigeben", id, modus: "anonym", bewertung: b.id, revision: 1 });
  }
  const werte = (await org.ansicht("leitung", id))!.leitung!.werte!;
  assert.deepEqual(werte.einheiten.map(e => e.einheit), [buerger], "one contribution from the other unit stays hidden");
  assert.equal(werte.gesamt!.find(w => w.label === "Strategie und Wirkung")!.wert, 25);

  // Moving an active contribution would pull it out of its published group.
  const zumBauamt = await link(bau);
  await abgelehnt("a", { aktion: "beitreten", einladung: zumBauamt, modus: "anonym" });
  await ok("a", { aktion: "zurueckziehen", id, bewertung: bewertungen.a });
  await ok("a", { aktion: "beitreten", einladung: zumBauamt, modus: "anonym" });
  assert.equal((await org.vorbereitung("a", id))?.einheit, "Bauamt");
  assert.equal((await org.ansicht("leitung", id))!.leitung!.werte!.gesamt, null);

  // A personal invitation sets the unit as named in it, also back to none.
  const persoenlichAnnehmen = async (name: string, einheit?: string) => {
    await ok("leitung", { aktion: "einladen", id, email: `${name}@example.org`, einheit });
    return { aktion: "beitreten", einladung: mails.at(-1)!.text.match(/einladung\/([a-f0-9-]+)/)![1], modus: "anonym" } as const;
  };
  await abgelehnt("d", await persoenlichAnnehmen("d"));
  await ok("a", await persoenlichAnnehmen("a"));
  assert.equal((await org.vorbereitung("a", id))?.einheit, null);
  await ok("a", await persoenlichAnnehmen("a", bau));

  await ok("leitung", { aktion: "einheitLoeschen", id, einheit: buerger });
  assert.equal((await org.vorbereitung("b", id))?.einheit, null, "members stay without a unit");
  assert.equal((await dienste.db.select().from(freigabe)).length, 3, "so do their contributions");
  await ok("leitung", { aktion: "linkSperren", id, einheit: bau });
  assert.equal(await org.einladung(null, zumBauamt), undefined);
  const letzter = await link(bau);
  zeit += LINK_TAGE * 86400_000;
  assert.equal(await org.einladung(null, letzter), undefined, "links expire");
  await abgelehnt("fremd", { aktion: "beitreten", einladung: letzter, modus: "anonym" });
});

test("sharing a large catalogue into many organisations cannot fill the database", async t => {
  const { dienste, schliessen } = await testKonten();
  t.after(schliessen);
  const person = { id: "a", email: "a@example.org" };
  await dienste.db.insert(user).values({ ...person, name: "a" });
  // Random text does not compress, so each copy takes about 3.5 MiB.
  const [massnahme] = katalog().massnahmen;
  const gross = { ...katalog(), massnahmen: Array.from({ length: 30 }, () => ({ ...massnahme, beschreibung: randomBytes(90_000).toString("base64") })) };
  const b = await dienste.bewertungen.erstelle(person.id, beispielStand({ katalog: gross }));
  assert.ok(typeof b === "object");
  const teile = async () => {
    const o = await dienste.organisationen.ausfuehren(person, { aktion: "erstellen", name: "Kommune", modus: "namentlich" });
    assert.ok("id" in o);
    return { id: o.id, ergebnis: await dienste.organisationen.ausfuehren(person, { aktion: "freigeben", id: o.id, modus: "namentlich", bewertung: b.id, revision }) };
  };
  let revision = 1;
  const geteilt: string[] = [];
  for (let i = 0; i < 8; i++) {
    const { id, ergebnis } = await teile();
    if ("fehler" in ergebnis) { assert.match(ergebnis.fehler, /Speicherplatz .* ist voll/); break; }
    geteilt.push(id);
  }
  assert.ok(geteilt.length >= 3 && geteilt.length < 8, `${geteilt.length} copies fit`);
  const [{ belegt }] = await dienste.db.select({ belegt: sql<string>`sum(pg_column_size(${freigabe.katalog}))` }).from(freigabe);
  assert.ok(Number(belegt) <= MAX_SPEICHER_PRO_KONTO);

  // An account from before the limit keeps everything and can still read, change and delete it.
  const weitere: string[] = [];
  for (let i = 0; i < 4; i++) {
    const { id } = await teile();
    await dienste.db.execute(sql`insert into freigabe select ${id}, user_id, bewertung_id, stand, katalog, geteilt_am from freigabe where org_id = ${geteilt[0]}`);
    weitere.push(id);
  }
  assert.ok((await dienste.organisationen.freigabe(person.id, weitere[0], b.id))?.katalog);
  assert.ok(typeof await dienste.bewertungen.aktualisiere(person.id, b.id, beispielStand({ katalog: katalog() }), 1) === "object");
  for (const id of [...weitere, geteilt[0]]) {
    assert.ok("id" in await dienste.organisationen.ausfuehren(person, { aktion: "zurueckziehen", id, bewertung: b.id }));
  }
  assert.ok(typeof await dienste.bewertungen.aktualisiere(person.id, b.id, beispielStand({ katalog: gross }), 2) === "object");
  revision = 3;
  assert.ok("id" in (await teile()).ergebnis, "withdrawing a share frees its space");
});
