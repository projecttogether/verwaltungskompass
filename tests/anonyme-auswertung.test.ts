import test from "node:test";
import assert from "node:assert/strict";
import { ALTE_GRUPPE, werteAnonymAus, type Zuordnung } from "../src/lib/anonyme-auswertung";
import { berechneScore, FRAGEBOGEN_VERSION, FRAGEN, KATEGORIEN, TEILE, type Kategorie } from "../src/lib/reifegrad-model";

type Beitraege = Parameters<typeof werteAnonymAus>[0];
const beitrag = (bewertungId: string, antworten: Record<string, number>, fragebogenVersion = FRAGEBOGEN_VERSION, einheit: string | null = null) =>
  ({ bewertungId, einheit, stand: { ebene: "gesamtverwaltung" as const, fragebogenVersion, antworten } });
const voll = (wert: number) => Object.fromEntries(FRAGEN.map(f => [f.id, wert]));

/** Repeated evaluations that remember their groups, as the database does. */
function auswertung() {
  let nr = 0;
  let zuordnung: Zuordnung[] = [];
  return (beitraege: Beitraege) => {
    const { gesamt: werte, einheiten, neu } = werteAnonymAus(beitraege, zuordnung, () => `g${++nr}`);
    zuordnung = [...zuordnung, ...neu];
    return { neu, wert: (label: string) => werte?.find(w => w.label === label)?.wert ?? null, werte, einheiten };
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

test("a leaving member ends their group for good, so no two published groups overlap", () => {
  const rechne = auswertung();
  const [a, b, c, ...neue] = [4, 2, 0, 4, 4, 4].map((wert, i) => beitrag(`b${i}`, voll(wert)));
  assert.equal(rechne([a, b, c]).wert("Gesamt"), 50);
  assert.equal(rechne([a, b, ...neue.slice(0, 2)]).werte, null, "50 % minus this average would compare two single members");
  // With a and b counted again, 90 % for five would bound the leaving member's score to about zero.
  assert.equal(rechne([a, b, ...neue]).wert("Gesamt"), 100, "only the three new ones count");
  assert.equal(rechne([a, b, c, ...neue]).wert("Gesamt"), 75);
});

test("contributions from before fixed groups never count", () => {
  const drei = [0, 1, 2].map(i => beitrag(`b${i}`, voll(2)));
  const alt = drei.flatMap(b => (Object.keys(KATEGORIEN) as Kategorie[]).map(kategorie => ({ bewertungId: b.bewertungId, kategorie, gruppe: ALTE_GRUPPE })));
  assert.deepEqual(werteAnonymAus(drei, alt, () => "neu"), { gesamt: null, einheiten: [], neu: [] });
});

test("the total says nothing beyond the shown topics", () => {
  const themen = (f: Record<string, number>) => auswertung()([0, 1, 2].map(i => beitrag(`b${i}`, i ? voll(0) : { ...voll(0), ...f }))).werte!;
  const [a, b] = [themen({ f1: 4, f4: 4 }), themen({ f2: 4, f5: 4 })];
  assert.deepEqual(a, b);
  const gezeigt = a.slice(1).reduce((s, t, i) => s + t.wert! * TEILE[i].fragen.length, 0) / FRAGEN.length;
  assert.equal(a[0].wert, Math.round(gezeigt), "computed from the rounded values");
});

test("the total equals the mean score of complete assessments", () => {
  const antworten = [voll(4), voll(1), { ...voll(2), f1: 0, f7: 4 }];
  const { wert, werte } = auswertung()(antworten.map((a, i) => beitrag(`b${i}`, a)));
  assert.equal(wert("Gesamt"), Math.round(antworten.reduce((s, a) => s + berechneScore(a).prozent, 0) / 3));
  assert.equal(werte?.length, 6);
  const ohnePersonal = auswertung()(antworten.map((a, i) => beitrag(`b${i}`, i ? a : { ...a, f7: undefined, f8: undefined } as never)));
  assert.equal(ohnePersonal.wert("Personal"), null);
  assert.equal(ohnePersonal.wert("Gesamt"), null, "the total would hint at the two others' answers on staff");
});

test("contributions from another questionnaire version do not count", () => {
  const rechne = auswertung();
  assert.equal(rechne([0, 1, 2].map(i => beitrag(`b${i}`, voll(2), i ? FRAGEBOGEN_VERSION : FRAGEBOGEN_VERSION + 1))).werte, null);
});

test("small units stay out of the total, so subtracting the visible units reveals nothing", () => {
  const rechne = auswertung();
  const in_ = (einheit: string | null, werte: number[], ab = 0) => werte.map((w, i) => beitrag(`${einheit}${i + ab}`, voll(w), undefined, einheit));
  const a = in_("a", [4, 4, 1]);
  const klein = in_("b", [0, 0]);
  const vorher = rechne([...a, ...klein]);
  assert.deepEqual(vorher.einheiten.map(e => e.einheit), ["a"]);
  assert.deepEqual(vorher.werte, vorher.einheiten[0].werte, "the two of unit b must not shift the total");
  assert.deepEqual(rechne([...a, ...in_("a", [0], 3), ...klein]).einheiten, vorher.einheiten, "a fourth contribution stays hidden");
  const nachher = rechne([...a, ...klein, ...in_("b", [3], 2)]);
  assert.deepEqual(nachher.einheiten.map(e => e.werte[0].wert), [75, 25]);
  assert.equal(nachher.wert("Gesamt"), 50);
});

test("deleting units keeps published groups and pools only waiting contributions", () => {
  const rechne = auswertung();
  const mitglieder = [4, 4, 1, 0, 0, 0].map((w, i) => beitrag(`b${i}`, voll(w), undefined, i < 4 ? "a" : "b"));
  const vorher = rechne(mitglieder);
  assert.equal(vorher.wert("Gesamt"), 75);
  const ohne = rechne(mitglieder.map(b => ({ ...b, einheit: null })));
  assert.deepEqual(ohne.einheiten.map(e => [e.einheit, e.werte[0].wert]), [[null, 38]]);
  assert.ok(ohne.neu.every(z => ["b3", "b4", "b5"].includes(z.bewertungId)), "only the waiting ones form a new group");
});

test("a contribution enters at most one group per topic, and every group has three", () => {
  let saat = 7;
  const zufall = (n: number) => (saat = (saat * 48271) % 2147483647) % n;
  for (let lauf = 0; lauf < 40; lauf++) {
    const rechne = auswertung();
    const gruppen = new Map<string, Set<string>>();
    const themaVon = new Map<string, Kategorie>();
    let aktiv: Beitraege = [];
    let nr = 0;
    for (let schritt = 0; schritt < 60; schritt++) {
      if (zufall(3) && aktiv.length < 20) {
        aktiv.push(beitrag(`b${nr++}`, Object.fromEntries(FRAGEN.filter(() => zufall(4)).map(f => [f.id, zufall(5)])), undefined, [null, "a", "b"][zufall(3)]));
      } else if (aktiv.length) {
        const weg = zufall(aktiv.length);
        aktiv = aktiv.filter((_, i) => i !== weg);
      }
      for (const z of rechne(aktiv).neu) {
        assert.ok(![...gruppen].some(([name, g]) => name !== z.gruppe && themaVon.get(name) === z.kategorie && g.has(z.bewertungId)));
        themaVon.set(z.gruppe, z.kategorie);
        gruppen.set(z.gruppe, (gruppen.get(z.gruppe) ?? new Set()).add(z.bewertungId));
      }
    }
    assert.ok(gruppen.size > 5);
    assert.ok([...gruppen.values()].every(g => g.size === 3));
  }
});
