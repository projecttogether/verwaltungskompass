import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { KontoStart } from "../src/components/check/check";
import { merkeStart, startzustand } from "../src/components/check/startzustand";
import { ladeSitzung, speichereSitzung, SITZUNGS_SCHLUESSEL } from "../src/components/check/sitzungsspeicher";
import type { BewertungStand } from "../src/lib/bewertung";
import { FRAGEBOGEN_VERSION } from "../src/lib/reifegrad-model";
import { katalog } from "./fixtures";

function tabSpeicher(t: TestContext) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  return values;
}

test("browser Back restores the tab state instead of the page data of the first visit", (t) => {
  tabSpeicher(t);
  const stand = (antworten: Record<string, number>): BewertungStand => ({
    version: 1, fragebogenVersion: FRAGEBOGEN_VERSION, phase: "assessment", aktuelleFrage: 0,
    kontext: { orgName: "Testkommune", funktion: "", positionFachbereich: "", ebene: "gesamtverwaltung" },
    antworten, nachrichten: [], katalog: null,
  });
  const leer: KontoStart = { aktiv: true, organisationen: [], vorbereitung: null, mitglied: null, bewertung: null, angefragt: null, neu: false, speichern: false };
  const neu = { ...leer, neu: true };
  const geoeffnet = { ...leer, angefragt: "a", bewertung: { id: "a", vorherigeId: null, revision: 1, stand: stand({}) } };
  assert.equal(startzustand(neu).sitzung, null);
  assert.equal(startzustand(geoeffnet).sitzung?.revision, 1);
  merkeStart(neu);
  merkeStart(geoeffnet);
  speichereSitzung({ stand: stand({ f1: 4 }), bewertungId: "a", revision: 5 });
  for (const konto of [neu, geoeffnet]) {
    const { auftrag, sitzung } = startzustand(konto);
    assert.deepEqual(sitzung?.stand.antworten, { f1: 4 });
    assert.equal(sitzung?.revision, 5);
    assert.equal(auftrag.neu || !!auftrag.bewertung, false);
  }
  assert.equal(startzustand({ ...neu }).sitzung, null, "a new visit starts a new assessment");
  // Dropped details stay dropped: the restored state counts, not what the organisation prepared.
  const vorbereitet: KontoStart = { ...neu, vorbereitung: { id: "o", name: "Kommune", modus: "anonym", einheit: null, kommune: "", vorgaben: "Größe: 180" } };
  assert.ok(startzustand(vorbereitet).auftrag.vorbereitung);
  merkeStart(vorbereitet);
  assert.equal(startzustand(vorbereitet).sitzung?.stand.kontext.vorgaben, undefined);
});

test("legacy tab restoration preserves valid answers and conversation when its catalogue is invalid", (t) => {
  const values = tabSpeicher(t);
  const oldCatalogue = katalog();
  const legacy = {
    phase: "chat", aktuelleFrageIndex: 14, kommune: "Testkommune", funktion: "Amtsleitung",
    positionFachbereich: "Personal", ebene: "gesamtverwaltung", antworten: { f1: 4, f15: 0 },
    messages: [{ role: "user", content: "Frage" }, { role: "assistant", content: "Antwort" }],
    katalog: { ...oldCatalogue, massnahmen: [{ ...oldCatalogue.massnahmen[0], verantwortung: "fremd", wer: "Amtsleitung", eigener_beitrag: "" }] },
  };
  values.set("kompass_state", JSON.stringify(legacy));
  const restored = ladeSitzung();
  assert.ok(restored);
  assert.deepEqual(restored.stand.antworten, legacy.antworten);
  assert.deepEqual(restored.stand.nachrichten, legacy.messages);
  assert.equal(restored.stand.kontext.orgName, legacy.kommune);
  assert.equal(restored.stand.phase, "chat");
  assert.equal(restored.stand.fragebogenVersion, FRAGEBOGEN_VERSION);
  assert.equal(restored.stand.katalog, null);
  assert.deepEqual(ladeSitzung(), restored, "reading twice must not consume the legacy state");
  speichereSitzung(restored);
  assert.equal(values.has("kompass_state"), false);
  assert.equal(values.has(SITZUNGS_SCHLUESSEL), true);
  assert.deepEqual(ladeSitzung(), restored);
});
