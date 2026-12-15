import test from "node:test";
import assert from "node:assert/strict";
import { anfrage, anmelden, beispielStand, params, testKonten, BASIS } from "./konto-fixtures";
import { katalog } from "./fixtures";
import { neuerBewertungStand } from "../src/lib/bewertung";
import { leseMitglied } from "../src/lib/konto-dienste";
import { erstelleErinnerungen } from "../src/lib/erinnerungen";
import { POST, PUT } from "../src/app/api/bewertungen/[id]/wiederholung/route";

test("members opt in, reschedule, cancel and repeat only their own assessment", async t => {
  let zeit = new Date("2026-08-31T12:00:00Z");
  const jetzt = () => zeit;
  const { dienste, mails, schliessen } = await testKonten({ jetzt });
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "mitglied@example.org");
  const fremd = await anmelden(dienste, mails, "fremd@example.org");
  const { id: userId } = (await leseMitglied(dienste, new Headers({ cookie })))!;
  const stand = beispielStand({ katalog: katalog(), kiAnbieter: "anthropic", uebersprungen: ["f3"] });
  const start = await dienste.bewertungen.erstelle(userId, stand);
  assert.ok(typeof start === "object");
  const { id } = start;
  const pfad = `/api/bewertungen/${id}/wiederholung`;
  const erinnere = (monate: unknown, auth = cookie, origin?: string) =>
    PUT(anfrage(pfad, { methode: "PUT", cookie: auth, origin, body: { monate } }), params(id));
  const wiederhole = (auth = cookie, origin?: string) =>
    POST(anfrage(pfad, { methode: "POST", cookie: auth, origin }), params(id));
  const termin = async () => (await dienste.bewertungen.liste(userId)).find(b => b.id === id)!.erinnerungAm;
  assert.equal(await termin(), null);
  for (const [auth, origin, status] of [["", BASIS, 401], [fremd, BASIS, 404], [cookie, "https://fremd.example", 403]] as const) {
    assert.equal((await erinnere(3, auth, origin)).status, status);
    assert.equal((await wiederhole(auth, origin)).status, status);
  }
  assert.equal((await erinnere(1)).status, 400);
  assert.equal((await erinnere(3)).status, 200);
  assert.equal((await termin())?.toISOString(), "2026-11-30T12:00:00.000Z");
  await erinnere(6);
  assert.equal((await termin())?.toISOString(), "2027-02-28T12:00:00.000Z");
  await erinnere(null);
  assert.equal(await termin(), null);

  await erinnere(3);
  mails.length = 0;
  await dienste.erinnerungen.sendeFaellige();
  assert.equal(mails.length, 0);
  zeit = new Date("2026-11-30T12:00:00Z");
  const fehler = erstelleErinnerungen({ db: dienste.db, mail: { async sende() { throw new Error("offline"); } }, baseURL: BASIS, jetzt });
  await fehler.sendeFaellige();
  assert.ok(await termin());
  await Promise.all([dienste.erinnerungen.sendeFaellige(), dienste.erinnerungen.sendeFaellige()]);
  assert.equal(await termin(), null);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].an, "mitglied@example.org");
  assert.ok(mails[0].text.includes(BASIS + "/konto"));
  assert.doesNotMatch(JSON.stringify(mails[0]), /Testkommune|Personal|Lernzeit/);

  await erinnere(3);
  const neu = await wiederhole();
  assert.equal(neu.status, 201);
  const { id: neueId } = await neu.json();
  assert.equal(await termin(), null);
  const wiederholung = await dienste.bewertungen.lade(userId, neueId);
  assert.equal(wiederholung?.vorherigeId, id);
  assert.deepEqual(wiederholung?.stand, { ...neuerBewertungStand(stand.kontext), kiAnbieter: stand.kiAnbieter });
  assert.deepEqual((await dienste.bewertungen.lade(userId, id))?.stand, stand);
  assert.equal((await POST(anfrage(pfad, { methode: "POST", cookie }), params(neueId))).status, 404);
  await erinnere(3);
  await dienste.konten.beantrageLoeschung(userId);
  assert.equal(await termin(), null);
  await dienste.bewertungen.loesche(userId, id);
  assert.equal((await dienste.bewertungen.lade(userId, neueId))?.vorherigeId, null);
});
