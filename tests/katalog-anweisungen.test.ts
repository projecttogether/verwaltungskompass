import test from "node:test";
import assert from "node:assert/strict";
import { ANTWORTPROTOKOLL } from "../src/lib/beratung-protokoll";
import { katalogAnweisungen, katalogAuftrag } from "../src/lib/katalog-anweisungen";
import { KATEGORIEN } from "../src/lib/reifegrad-model";

const anweisungen = katalogAnweisungen({ orgTyp: "Landkreis", ebeneLabel: "Amt / Fachbereich" });

test("catalogue instructions define the schema the route validates", () => {
  for (const feld of ["titel", "beschreibung", "bereich", "aufwand", "verantwortung", "wer", "eigener_beitrag"]) {
    assert.ok(anweisungen.includes(`"${feld}"`), `missing schema field: ${feld}`);
  }
  for (const kategorie of Object.values(KATEGORIEN)) assert.ok(anweisungen.includes(kategorie.label), kategorie.label);
  assert.ok(anweisungen.includes("niedrig ODER hoch") && anweisungen.includes("eigen ODER fremd"));
  assert.match(anweisungen, /Landkreis/);
  assert.match(anweisungen, /Amt \/ Fachbereich/);
});

test("catalogue instructions ask for a short placement, an imperative first step and a plausible contribution", () => {
  for (const kriterium of ["**Einordnung:**", "**Erster Schritt:**", "**Beitrag:**"]) assert.ok(anweisungen.includes(kriterium), kriterium);
  assert.match(anweisungen, /Nenne keine Fragen, Bereiche, Antwortstufen, Prozentwerte oder Punktzahlen/, "measures place the unit in their own words instead of quoting answers");
  assert.match(anweisungen, /Imperativ/);
  assert.match(anweisungen, /höchstens 400 Zeichen/, "descriptions stay as short as before");
  assert.match(anweisungen, /## Ungeeignete Maßnahmen/);
  assert.match(anweisungen, /ohne erfundene Zahlen/);
});

test("catalogue instructions name deciders, keep to the user's authority and allow fewer measures", () => {
  assert.match(anweisungen, /Fehlen Angaben zu Rolle, Befugnissen, Budget oder Personal, erfinde sie nicht/);
  assert.match(anweisungen, /entscheidende Stelle als Funktion oder Gremium/);
  assert.match(anweisungen, /kein Budget/);
  assert.match(anweisungen, /weniger als 6 in Ordnung/);
  assert.doesNotMatch(anweisungen, /nicht mehr, nicht weniger/, "6 to 9 is a target, not a quota");
});

test("the catalogue task differs for a first catalogue and a refresh", () => {
  assert.match(katalogAuftrag(false), /ersten Maßnahmenkatalog/);
  const refresh = katalogAuftrag(true);
  for (const schritt of ["Übernimm", "Passe", "Entferne", "Ergänze"]) assert.ok(refresh.includes(schritt), schritt);
});

test("the reply protocol describes the page layout and a short opening", () => {
  assert.match(ANTWORTPROTOKOLL, /## Was die Person auf dem Bildschirm sieht/);
  assert.match(ANTWORTPROTOKOLL, /rechts neben dem Chat/);
  assert.match(ANTWORTPROTOKOLL, /Reiter „Maßnahmen“/);
  assert.match(ANTWORTPROTOKOLL, /Liste im Chat keine Maßnahmen auf/);
  assert.match(ANTWORTPROTOKOLL, /In Chat-Antworten siehst du den Inhalt des Katalogs nicht/, "only the chat request lacks the catalogue; a refresh receives the previous one");
  assert.match(ANTWORTPROTOKOLL, /## Einstieg in die Beratung/);
  assert.match(ANTWORTPROTOKOLL, /höchstens eine Frage/);
  assert.match(ANTWORTPROTOKOLL, /Frage nicht noch einmal danach/);
  assert.match(ANTWORTPROTOKOLL, /## Rolle und Handlungsspielraum/);
});
