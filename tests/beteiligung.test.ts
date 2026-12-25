import test from "node:test";
import assert from "node:assert/strict";
import { berechneBeteiligung } from "../src/lib/beteiligung";
import { ERINNERUNG_TAGE, type OrgAktion } from "../src/lib/organisation";
import { mitglied, user } from "../src/lib/db/schema";
import { beispielStand, testKonten } from "./konto-fixtures";

const einheiten = [{ id: "a", personen: 6 }, { id: "b", personen: 4 }];

test("anonymous participation only shows steps of three and a total of those steps", () => {
  const b = berechneBeteiligung("anonym", einheiten, [
    { einheit: "a", begonnen: 6, abgeschlossen: 5 }, { einheit: "b", begonnen: 2, abgeschlossen: 1 }, { einheit: null, begonnen: 1, abgeschlossen: 0 },
  ]);
  assert.deepEqual(b.einheiten, [
    { einheit: "a", eingeladen: 6, begonnen: 6, abgeschlossen: 3, quote: 50 },
    { einheit: "b", eingeladen: 4, begonnen: 0, abgeschlossen: 0, quote: 0 },
    { einheit: null, eingeladen: null, begonnen: 0, abgeschlossen: 0, quote: null },
  ]);
  // The exact sums are 9 and 6. Minus the shown unit they would give away the hidden ones.
  assert.deepEqual(b.gesamt, { einheit: null, eingeladen: 10, begonnen: 6, abgeschlossen: 3, quote: 30 });
});

test("one more member changes nothing until a step is full", () => {
  const bei = (n: number) => berechneBeteiligung("anonym", einheiten, [{ einheit: "a", begonnen: n, abgeschlossen: n }]);
  assert.deepEqual(bei(0), bei(2), "none and two look the same");
  assert.deepEqual(bei(3), bei(5));
  assert.notDeepEqual(bei(2), bei(3));
});

test("named participation is exact and a rate never exceeds 100 percent", () => {
  const b = berechneBeteiligung("namentlich", einheiten, [{ einheit: "a", begonnen: 9, abgeschlossen: 8 }, { einheit: "b", begonnen: 2, abgeschlossen: 1 }]);
  assert.deepEqual(b.einheiten.map(e => [e.begonnen, e.abgeschlossen, e.quote]), [[9, 8, 100], [2, 1, 25]]);
  assert.deepEqual([b.gesamt.begonnen, b.gesamt.abgeschlossen, b.gesamt.quote], [11, 9, 90]);
  const ohne = berechneBeteiligung("namentlich", [], [{ einheit: null, begonnen: 2, abgeschlossen: 1 }]);
  assert.deepEqual([ohne.gesamt.quote, ohne.einheiten.length], [null, 1]);
});

test("the dashboard counts starts and shares, and reminders reach only those who are missing", async t => {
  let zeit = Date.now();
  const { dienste, mails, hintergrund, schliessen } = await testKonten({ jetzt: () => new Date(zeit) });
  t.after(schliessen);
  const org = dienste.organisationen;
  const namen = ["leitung", "a", "b", "c", "d", "e"];
  await dienste.db.insert(user).values(namen.map(name => ({ id: name, name, email: `${name}@example.org` })));
  const tue = (name: string, aktion: OrgAktion) => org.ausfuehren({ id: name, email: `${name}@example.org` }, aktion);
  const ok = async (name: string, aktion: OrgAktion) => {
    const e = await tue(name, aktion);
    assert.ok("id" in e, JSON.stringify(e));
    return e.id;
  };
  const modus = "anonym";
  const id = await ok("leitung", { aktion: "erstellen", name: "Kommune", modus });
  await ok("leitung", { aktion: "einheitAnlegen", id, name: "Bauamt", personen: 6 });
  const einheit = (await org.ansicht("leitung", id))!.leitung!.einheiten[0].id;
  await ok("leitung", { aktion: "linkErneuern", id, einheit });
  const link = (await org.ansicht("leitung", id))!.leitung!.einheiten[0].link!;
  for (const name of namen) await ok(name, { aktion: "beitreten", einladung: link, modus });
  const stand = async () => (await org.ansicht("leitung", id))!.leitung!.beteiligung.gesamt;
  const zahlen = async () => { const b = await stand(); return [b.begonnen, b.abgeschlossen, b.quote]; };

  assert.ok("fehler" in await tue("a", { aktion: "beginnen", id, modus: "namentlich" }), "a start counts only under the mode the member saw");
  assert.ok("fehler" in await tue("fremd", { aktion: "beginnen", id, modus }));
  for (const name of ["leitung", "a", "b"]) await ok(name, { aktion: "beginnen", id, modus });
  assert.deepEqual(await zahlen(), [0, 0, 0], "two members and the admin are not three members");
  await ok("c", { aktion: "beginnen", id, modus });
  assert.deepEqual(await zahlen(), [3, 0, 0]);

  const teile = async (name: string, m: "anonym" | "namentlich") => {
    const b = await dienste.bewertungen.erstelle(name, beispielStand());
    assert.ok(typeof b === "object");
    await ok(name, { aktion: "freigeben", id, modus: m, bewertung: b.id, revision: 1 });
  };
  for (const name of ["a", "b", "c"]) await teile(name, modus);
  assert.deepEqual(await zahlen(), [3, 3, 50]);
  await teile("d", modus);
  assert.deepEqual(await zahlen(), [3, 3, 50], "a fourth share stays invisible");
  assert.doesNotMatch(JSON.stringify((await org.ansicht("leitung", id))!.leitung), /example\.org|geteiltAm/);

  await ok("leitung", { aktion: "einladen", id, email: "offen@example.org" });
  await ok("leitung", { aktion: "einladen", id, email: "alt@example.org" });
  const vorher = mails.length;
  const erinnern = { aktion: "erinnern", id } as const;
  assert.ok("fehler" in await tue("a", erinnern), "only the admin can remind");
  const antwort = await tue("leitung", erinnern);
  assert.deepEqual(antwort, { id }, "the answer says nothing about recipients");
  await Promise.all(hintergrund);
  assert.deepEqual(mails.slice(vorher).map(m => m.an).sort(), ["alt@example.org", "e@example.org", "offen@example.org"]);
  assert.match(mails.find(m => m.an === "e@example.org")!.text, new RegExp(`/konto/organisation/${id}$`));
  assert.match(mails.at(-1)!.text, /\/konto\/einladung\/[a-f0-9-]+$/);
  assert.ok("fehler" in await tue("leitung", erinnern), "a second click sends nothing");

  // Accounts marked for deletion and expired invitations get nothing.
  await dienste.db.insert(mitglied).values({ userId: "e", loeschungBeantragtAm: new Date(zeit) }).onConflictDoUpdate({ target: mitglied.userId, set: { loeschungBeantragtAm: new Date(zeit) } });
  zeit += 8 * 86400_000;
  assert.ok(8 > ERINNERUNG_TAGE);
  const zwischen = mails.length;
  await ok("leitung", erinnern);
  await Promise.all(hintergrund);
  assert.equal(mails.length, zwischen);

  // Exact counts start at zero after the change, so they never uncover earlier participation.
  await ok("leitung", { aktion: "namentlichWerden", id });
  assert.deepEqual(await zahlen(), [0, 0, 0]);
  await ok("a", { aktion: "beginnen", id, modus: "namentlich" });
  assert.deepEqual(await zahlen(), [1, 0, 0]);
  await teile("b", "namentlich");
  assert.deepEqual(await zahlen(), [2, 1, 17]);
});
