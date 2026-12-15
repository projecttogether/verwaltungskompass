import test from "node:test";
import assert from "node:assert/strict";
import { berechneScore, frageFortschritt, generiereEinschaetzung } from "../src/lib/reifegrad-model";
import { radarDaten } from "../src/components/check/radar-daten";

test("progress distinguishes zero-point answers, skips and open questions in all five topics", () => {
  const stand = frageFortschritt({ f1: 0, f4: 2 }, ["f2", "f7"]);
  assert.deepEqual(stand.teile.map(t => [t.beantwortet, t.fragen.length]), [[1, 3], [1, 3], [0, 2], [0, 4], [0, 3]]);
  assert.deepEqual(stand.teile[0].fragen.map(f => f.status), ["beantwortet", "uebersprungen", "offen"]);
  assert.deepEqual([stand.beantwortet, stand.uebersprungen, stand.offen], [2, 2, 11]);
});

test("radar distinguishes zero from missing data and highlights tied lows", () => {
  const radar = radarDaten(berechneScore({ f1: 0, f4: 4, f7: 0, f13: 3 }));
  assert.deepEqual(radar.achsen.map(a => a.wert), [0, 100, 0, null, 75]);
  assert.deepEqual(radar.achsen.filter(a => a.tief).map(a => a.teil), ["A", "C"]);
  assert.equal(radar.flaeche, null);
  assert.deepEqual(radar.achsen[0].punkt, [0, 0]);
  assert.equal(radar.achsen[3].punkt, null);
});

test("radar uses the rounded percentage on each axis and only closes with five scores", () => {
  const radar = radarDaten(berechneScore({ f1: 3, f2: 2, f4: 4, f7: 2, f9: 1, f15: 3 }));
  assert.equal(radar.flaeche?.length, 5);
  assert.deepEqual(radar.achsen.map(a => Math.round(Math.hypot(...a.punkt!))), [63, 100, 50, 25, 75]);
  assert.deepEqual(radar.achsen.filter(a => a.tief).map(a => a.teil), ["D"]);
});

test("a single score or equal scores give no relative weakness in chart or explanation", () => {
  const einzeln = berechneScore({ f1: 4 });
  const gleich = berechneScore({ f1: 2, f4: 2, f7: 2, f9: 2, f13: 2 });
  for (const score of [einzeln, gleich]) assert.ok(radarDaten(score).achsen.every(a => !a.tief));
  assert.match(generiereEinschaetzung(einzeln), /Für einen Vergleich/);
  assert.match(generiereEinschaetzung(gleich), /jeweils 50%/);
});
