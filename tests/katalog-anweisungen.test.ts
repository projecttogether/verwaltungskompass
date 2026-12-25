import test from "node:test";
import assert from "node:assert/strict";
import { ANTWORTPROTOKOLL, CHAT_PRUEFUNG } from "../src/lib/beratung-protokoll";
import { katalogAnweisungen, katalogAuftrag } from "../src/lib/katalog-anweisungen";
import { KATEGORIEN } from "../src/lib/reifegrad-model";

const anweisungen = katalogAnweisungen({ orgTyp: "Landkreis", ebeneLabel: "Amt / Fachbereich" });

test("catalogue instructions define the schema the route validates", () => {
  for (const feld of ["titel", "beschreibung", "bereich", "aufwand", "verantwortung", "wer", "eigener_beitrag", "hinweise"]) {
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
  assert.match(ANTWORTPROTOKOLL, /Höchstens eine Frage pro Antwort/);
  assert.match(ANTWORTPROTOKOLL, /Frage nicht noch einmal danach/);
  assert.match(ANTWORTPROTOKOLL, /## Rolle und Handlungsspielraum/);
});

test("the opening covers one topic, points to the catalogue and invites changes", () => {
  const einstieg = ANTWORTPROTOKOLL.split("## Einstieg in die Beratung")[1].split("\n## ")[0];
  const teile = ["1. Der schwächste Bereich", "2. Das eine Thema", "3. Ein konkreter erster Schritt", "4. Der Hinweis auf den Maßnahmenkatalog", "5. Die Einladung zum Anpassen"];
  const stellen = teile.map((teil) => einstieg.indexOf(teil));
  assert.ok(stellen.every((stelle, i) => stelle > (stellen[i - 1] ?? -1)), `parts in order: ${stellen}`);
  assert.match(einstieg, /Fehlt die Rolle.*bitte in der Einladung darum/, "a missing role no longer replaces the opening with a question");
  assert.match(CHAT_PRUEFUNG, /erste Antwort.*keine Rückfrage, kein Token/);
});

test("users' questions come first and every own question must change a measure", () => {
  assert.match(ANTWORTPROTOKOLL, /Auf eine Frage der Person folgt nie nur eine Rückfrage/);
  assert.match(ANTWORTPROTOKOLL, /Frage nur, wenn die Antwort den Maßnahmenkatalog ändert/);
  assert.match(CHAT_PRUEFUNG, /Beantworte jede Frage, bevor du selbst etwas fragst/);
  assert.match(ANTWORTPROTOKOLL, /Entscheide bei jedem Beispiel zuerst, ob die Größe der Kommune für das Thema zählt/);
  assert.match(anweisungen, /nur Projekte aus ähnlich großen Kommunen/);
});

test("neither the chat nor the catalogue quotes legal limits from memory", () => {
  for (const text of [ANTWORTPROTOKOLL, CHAT_PRUEFUNG, anweisungen]) {
    assert.match(text, /Wertgrenzen, Paragrafen oder gesetzliche[n]? Fristen aus dem Gedächtnis/);
  }
});
