import test from "node:test";
import assert from "node:assert/strict";
import { werteAnonymAus, type Zuordnung } from "../src/lib/anonyme-auswertung";
import { berechneScore, FRAGEBOGEN_VERSION, FRAGEN, KATEGORIEN, type Kategorie } from "../src/lib/reifegrad-model";

type Beitraege = Parameters<typeof werteAnonymAus>[0];
const beitrag = (bewertungId: string, antworten: Record<string, number>, fragebogenVersion = FRAGEBOGEN_VERSION) =>
  ({ bewertungId, stand: { ebene: "gesamtverwaltung" as const, fragebogenVersion, antworten } });
const voll = (wert: number) => Object.fromEntries(FRAGEN.map(f => [f.id, wert]));

/** Repeated evaluations that remember their groups, as the database does. */
function auswertung() {
  let nr = 0;
  let zuordnung: Zuordnung[] = [];
  return (beitraege: Beitraege) => {
    const { werte, neu } = werteAnonymAus(beitraege, zuordnung, () => `g${++nr}`);
    const schluessel = (z: Zuordnung) => `${z.bewertungId}/${z.kategorie}`;
    const vorher = zuordnung;
    zuordnung = [...new Map([...zuordnung, ...neu].map(z => [schluessel(z), z])).values()];
    return { neu, vorher, wert: (label: string) => werte?.find(w => w.label === label)?.wert ?? null, werte };
  };
}

test("anonymous means change only with three more contributions, separately per topic", () => {
  const rechne = auswertung();
  const alle = [4, 2, 0, 4, 4, 4].map((f1, i) => beitrag(`b${i}`, i < 5 ? { f1, f7: i } : { f1 }));
  assert.equal(rechne(alle.slice(0, 2)).werte, null);
  const drei = rechne(alle.slice(0, 3));
  assert.equal(drei.wert("Strategie und Wirkung"), 50);
  for (const n of [4, 5]) assert.deepEqual(rechne(alle.slice(0, n)).werte, drei.werte);
  const sechs = rechne(alle);
  assert.equal(sechs.wert("Strategie und Wirkung"), 75);
  assert.equal(sechs.wert("Personal"), drei.wert("Personal"), "only five answered this topic");
});

test("leaving members take their whole group along until three new contributions arrive", () => {
  const rechne = auswertung();
  const [a, b, c, d, e, f] = [4, 4, 0, 0, 0, 0].map((wert, i) => beitrag(`b${i}`, voll(wert)));
  assert.equal(rechne([a, b, c]).wert("Gesamt"), 67);
  assert.equal(rechne([a, b, d]).werte, null, "67 % minus this average would compare two single members");
  assert.equal(rechne([a, b, d, e]).werte, null);
  assert.equal(rechne([a, b, d, e, f]).wert("Gesamt"), 40);
});

test("the total follows from the topics and equals the mean score of complete assessments", () => {
  const antworten = [voll(4), voll(1), { ...voll(2), f1: 0, f7: 4 }];
  const { wert, werte } = auswertung()(antworten.map((a, i) => beitrag(`b${i}`, a)));
  assert.equal(wert("Gesamt"), Math.round(antworten.reduce((s, a) => s + berechneScore(a).prozent, 0) / 3));
  assert.equal(werte?.length, 6);
  const ohnePersonal = auswertung()(antworten.map((a, i) => beitrag(`b${i}`, i ? a : { ...a, f7: undefined, f8: undefined } as never)));
  assert.equal(ohnePersonal.wert("Personal"), null);
  assert.equal(ohnePersonal.wert("Gesamt"), null, "the total would reveal the two others' answers on staff");
});

test("contributions from another questionnaire version do not count", () => {
  const rechne = auswertung();
  assert.equal(rechne([0, 1, 2].map(i => beitrag(`b${i}`, voll(2), i ? FRAGEBOGEN_VERSION : FRAGEBOGEN_VERSION + 1))).werte, null);
});

test("every new group brings three contributions no published group of the topic contained", () => {
  let saat = 7;
  const zufall = (n: number) => (saat = (saat * 48271) % 2147483647) % n;
  for (let lauf = 0; lauf < 40; lauf++) {
    const rechne = auswertung();
    let aktiv: Beitraege = [];
    let nr = 0;
    let gruppen = 0;
    for (let schritt = 0; schritt < 60; schritt++) {
      if (zufall(3) && aktiv.length < 20) {
        aktiv.push(beitrag(`b${nr++}`, Object.fromEntries(FRAGEN.filter(() => zufall(4)).map(f => [f.id, zufall(5)]))));
      } else if (aktiv.length) aktiv = aktiv.filter((_, i) => i !== zufall(aktiv.length));
      const { neu, vorher } = rechne(aktiv);
      for (const kategorie of Object.keys(KATEGORIEN) as Kategorie[]) {
        const bekannt = new Set(vorher.filter(z => z.kategorie === kategorie).map(z => z.bewertungId));
        const neueGruppen = Map.groupBy(neu.filter(z => z.kategorie === kategorie), z => z.gruppe);
        for (const mitglieder of neueGruppen.values()) {
          gruppen++;
          assert.ok(mitglieder.filter(z => !bekannt.has(z.bewertungId)).length >= 3);
          assert.ok(mitglieder.every(z => z.anzahl === mitglieder.length));
        }
      }
    }
    assert.ok(gruppen > 5);
  }
});
