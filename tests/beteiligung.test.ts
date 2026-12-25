import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { berechneBeteiligung, erreichteStufen } from "../src/lib/beteiligung";
import { ERINNERUNG_TAGE, type OrgAktion } from "../src/lib/organisation";
import { einheit as tabelleEinheit, mitglied, user } from "../src/lib/db/schema";
import { erstelleOrganisationen } from "../src/lib/organisationen";
import { beispielStand, testKonten } from "./konto-fixtures";

const einheiten = [{ id: "a", personen: 6 }, { id: "b", personen: 4 }];

const stufen = (einheit: string | null, begonnen: number, abgeschlossen: number) =>
  ({ einheit, ...erreichteStufen({ begonnen: 0, abgeschlossen: 0 }, { begonnen, abgeschlossen }) });

test("anonymous participation only shows steps of three and a total of those steps", () => {
  const b = berechneBeteiligung("anonym", einheiten, [stufen("a", 7, 5), stufen("b", 2, 1), stufen(null, 2, 0)]);
  assert.deepEqual(b.einheiten, [{ einheit: "a", eingeladen: 6, begonnen: 6, abgeschlossen: 3, quote: 50 }], "small units get no row");
  assert.deepEqual(b.verdeckt, ["b"], "and nothing says that members without a unit exist");
  // The exact sums are 11 and 6. Minus the shown unit they would give away the hidden ones.
  assert.deepEqual(b.gesamt, { einheit: null, eingeladen: 10, begonnen: 6, abgeschlossen: 3, quote: 30 });
  const ohne = (n: number) => berechneBeteiligung("anonym", einheiten, [stufen("a", 7, 5), stufen("b", 2, 1), stufen(null, n, 0)]);
  assert.deepEqual(ohne(0), ohne(2), "members without a unit stay unmentioned below the first step");
  assert.deepEqual(ohne(4).einheiten.map(e => [e.einheit, e.begonnen]), [["a", 6], [null, 3]], "and then count in steps like a unit");
  assert.equal(ohne(4).gesamt.begonnen, 9);
});

test("one more member changes nothing until a step is full, and a step never disappears", () => {
  const bei = (n: number) => berechneBeteiligung("anonym", einheiten, [stufen("a", n, n)]);
  assert.deepEqual(bei(0), bei(2), "none and two look the same");
  assert.deepEqual(bei(3), bei(5));
  assert.notDeepEqual(bei(2), bei(3));
  assert.deepEqual(erreichteStufen({ begonnen: 6, abgeschlossen: 3 }, { begonnen: 5, abgeschlossen: 0 }), { begonnen: 6, abgeschlossen: 3 });
});

test("named participation is exact and a rate never exceeds 100 percent", () => {
  const b = berechneBeteiligung("namentlich", einheiten, [{ einheit: "a", begonnen: 9, abgeschlossen: 8 }, { einheit: "b", begonnen: 2, abgeschlossen: 1 }]);
  assert.deepEqual(b.einheiten.map(e => [e.begonnen, e.abgeschlossen, e.quote]), [[9, 8, 100], [2, 1, 25]]);
  assert.deepEqual([b.gesamt.begonnen, b.gesamt.abgeschlossen, b.gesamt.quote], [11, 9, 90]);
  const ohne = berechneBeteiligung("namentlich", [], [{ einheit: null, begonnen: 2, abgeschlossen: 1 }]);
  assert.deepEqual([ohne.gesamt.quote, ohne.einheiten.length], [null, 1]);
  const leer = { einheit: null, begonnen: 0, abgeschlossen: 0 };
  assert.deepEqual(berechneBeteiligung("namentlich", einheiten, [leer]), berechneBeteiligung("namentlich", einheiten, []), "members without a unit only appear once they start");
  assert.equal(berechneBeteiligung("namentlich", einheiten, [{ ...leer, begonnen: 1 }]).einheiten.length, 3);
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

async function kommune(t: TestContext, namen: string[]) {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const { dienste, mails } = konten;
  const org = dienste.organisationen;
  await dienste.db.insert(user).values(["leitung", ...namen].map(name => ({ id: name, name, email: `${name}@example.org` })));
  const tue = (name: string, aktion: OrgAktion) => org.ausfuehren({ id: name, email: `${name}@example.org` }, aktion);
  const ok = async (name: string, aktion: OrgAktion) => {
    const e = await tue(name, aktion);
    assert.ok("id" in e, JSON.stringify(e));
    return e.id;
  };
  const modus = "anonym";
  const id = await ok("leitung", { aktion: "erstellen", name: "Kommune", modus });
  const leitung = async () => (await org.ansicht("leitung", id))!.leitung!;
  return {
    ...konten, org, id, ok, tue, leitung,
    async einheit(name: string) {
      await ok("leitung", { aktion: "einheitAnlegen", id, name, personen: 4 });
      const einheit = (await leitung()).einheiten.find(e => e.name === name)!.id;
      await ok("leitung", { aktion: "linkErneuern", id, einheit });
      return { id: einheit, link: (await leitung()).einheiten.find(e => e.name === name)!.link! };
    },
    async persoenlich(name: string, einheit?: string) {
      await ok("leitung", { aktion: "einladen", id, email: `${name}@example.org`, einheit });
      return mails.at(-1)!.text.match(/einladung\/([a-f0-9-]+)/)![1];
    },
    beitreten: (name: string, einladung: string) => ok(name, { aktion: "beitreten", einladung, modus }),
    beginnen: (name: string) => ok(name, { aktion: "beginnen", id, modus }),
  };
}

test("neither removing a unit nor moving a member reveals who took part", async t => {
  const k = await kommune(t, ["a", "b", "c", "d", "e", "f"]);
  const klein = await k.einheit("Klein");
  const gross = await k.einheit("Groß");
  await k.beitreten("a", klein.link);
  assert.deepEqual((await k.leitung()).beteiligung.einheiten, []);
  for (const name of ["b", "c"]) await k.beitreten(name, await k.persoenlich(name));
  const vorher = (await k.leitung()).beteiligung;
  for (const name of ["a", "b", "c"]) await k.beginnen(name);
  assert.deepEqual((await k.leitung()).beteiligung, vorher, "one in the small unit and two without a unit");
  // Merged with the two others, the only member of the unit would complete a step.
  await k.ok("leitung", { aktion: "einheitLoeschen", id: k.id, einheit: klein.id });
  const danach = await k.leitung();
  assert.deepEqual([danach.beteiligung.einheiten, danach.beteiligung.gesamt.begonnen], [[], 0]);
  assert.deepEqual(danach.einheiten.map(e => e.name), ["Groß"]);
  assert.equal(await k.org.einladung(null, klein.link), undefined);
  assert.ok("fehler" in await k.tue("leitung", { aktion: "linkErneuern", id: k.id, einheit: klein.id }));

  for (const name of ["d", "e"]) { await k.beitreten(name, gross.link); await k.beginnen(name); }
  await k.beitreten("a", gross.link);
  assert.deepEqual((await k.leitung()).beteiligung.einheiten, [], "a start does not move along");
  await k.beginnen("a");
  const drei = (await k.leitung()).beteiligung;
  assert.deepEqual(drei.einheiten.map(e => [e.einheit, e.begonnen]), [[gross.id, 3]]);
  // The admin knows whom they sent to another unit.
  await k.beitreten("d", await k.persoenlich("d"));
  await k.ok("e", { aktion: "austreten", id: k.id });
  assert.deepEqual((await k.leitung()).beteiligung, drei, "the step stays when a known member goes");
});

test("contributions of a removed unit never form an average with others", async t => {
  const k = await kommune(t, ["a", "b", "c"]);
  const { id: einheit, link } = await k.einheit("Klein");
  await k.beitreten("a", link);
  for (const name of ["b", "c"]) await k.beitreten(name, await k.persoenlich(name));
  for (const name of ["a", "b", "c"]) {
    const b = await k.dienste.bewertungen.erstelle(name, beispielStand());
    assert.ok(typeof b === "object");
    await k.ok(name, { aktion: "freigeben", id: k.id, modus: "anonym", bewertung: b.id, revision: 1 });
  }
  assert.equal((await k.leitung()).werte!.gesamt, null);
  await k.ok("leitung", { aktion: "einheitLoeschen", id: k.id, einheit });
  assert.equal((await k.leitung()).werte!.gesamt, null);
  await k.ok("leitung", { aktion: "namentlichWerden", id: k.id });
  assert.deepEqual((await k.dienste.db.select().from(tabelleEinheit)).length, 0, "the change to named mode removes the rest");
});

test("open invitations do not remind the admin, members who shared or accounts marked for deletion", async t => {
  const k = await kommune(t, ["a", "b", "neu"]);
  const { link } = await k.einheit("Bauamt");
  await k.beitreten("a", link);
  const b = await k.dienste.bewertungen.erstelle("a", beispielStand());
  assert.ok(typeof b === "object");
  await k.ok("a", { aktion: "freigeben", id: k.id, modus: "anonym", bewertung: b.id, revision: 1 });
  await k.dienste.db.insert(mitglied).values({ userId: "b", loeschungBeantragtAm: new Date() });
  for (const name of ["leitung", "a", "b", "neu"]) await k.persoenlich(name);
  const vorher = k.mails.length;
  await k.ok("leitung", { aktion: "erinnern", id: k.id });
  await Promise.all(k.hintergrund);
  assert.deepEqual(k.mails.slice(vorher).map(m => m.an), ["neu@example.org"]);
});

test("a reminder checks each recipient and the mode again right before sending", async t => {
  const k = await kommune(t, ["a", "b", "c"]);
  const { link } = await k.einheit("Bauamt");
  for (const name of ["a", "b", "c"]) await k.beitreten(name, link);
  const gesendet: { an: string; text: string }[] = [];
  let fertig: Promise<void> | undefined;
  const org = erstelleOrganisationen({
    db: k.dienste.db, baseURL: "http://localhost:3000", imHintergrund: arbeit => { fertig = arbeit; },
    mail: { async sende(m) {
      gesendet.push(m);
      if (gesendet.length > 1) return;
      await k.ok("leitung", { aktion: "namentlichWerden", id: k.id });
      const naechste = ["a", "b", "c"].find(name => !m.an.startsWith(name))!;
      await k.ok(naechste, { aktion: "austreten", id: k.id });
    } },
  });
  assert.ok("id" in await org.ausfuehren({ id: "leitung", email: "" }, { aktion: "erinnern", id: k.id }));
  await fertig;
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[0].text, /Freigaben sind anonym/);
  assert.match(gesendet[1].text, /Freigaben sind namentlich/);
});
