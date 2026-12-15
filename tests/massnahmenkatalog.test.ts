import test from "node:test";
import assert from "node:assert/strict";
import { erstelleKatalog, leseKatalog, gruppiereKatalog, exportiereKatalog } from "../src/lib/massnahmenkatalog";
import { katalog } from "./fixtures";

test("invalid catalogue entries are rejected without silently changing classifications", () => {
  const valid = katalog();
  const item = valid.massnahmen[0];

  // entries that cannot be parsed at all → whole catalogue throws
  for (const invalid of [null, { ...item, titel: " " }]) {
    assert.throws(() => leseKatalog({ ...valid, massnahmen: [invalid] }));
    assert.throws(() => erstelleKatalog(JSON.stringify({ massnahmen: [invalid] }), "Testkommune"));
  }
  for (const massnahmen of [[], {}, undefined]) assert.throws(() => leseKatalog({ ...valid, massnahmen }));
  assert.throws(() => leseKatalog({ ...valid, erstellt_am: "yesterday" }));
  assert.throws(() => erstelleKatalog("kein JSON", "Testkommune"));

  for (const invalid of [
    { ...item, aufwand: "mittel" },
    { ...item, verantwortung: "unbekannt" },
    { ...item, bereich: "Digitalisierung" },
    { ...item, bereich: "" },
    { ...item, verantwortung: "fremd" },
    { ...item, verantwortung: "fremd", wer: "Leitung", eigener_beitrag: " " },
  ]) {
    assert.throws(() => leseKatalog({ ...valid, massnahmen: [item, invalid] }));
    assert.throws(() => erstelleKatalog(JSON.stringify({ massnahmen: [invalid] }), "Testkommune"));
  }
  // Generation asks for 6–9; acceptance is intentionally independent of that target.
  assert.equal(leseKatalog({ ...valid, massnahmen: Array.from({ length: 15 }, () => item) }).massnahmen.length, 15);
});

test("only stored catalogues can supply pins, including across reloads while suggestions are pending", () => {
  const saved = katalog();
  saved.massnahmen[0].fixiert = true;
  saved.nurFixierte = true;
  assert.deepEqual(leseKatalog(JSON.parse(JSON.stringify(saved))), saved);
  const generated = erstelleKatalog(JSON.stringify(saved), saved.org_name);
  assert.equal(generated.massnahmen[0].fixiert, undefined);
  assert.equal(generated.nurFixierte, undefined);
});

test("the outlook survives storage and export, without accepting model figures or invalidating legacy catalogues", () => {
  const massnahmen = katalog().massnahmen;
  const folgen = { personal: "Vertretungen einarbeiten.", leistungen: "Terminbedarf prüfen.", digitalisierung: "Anträge online vorprüfen." };
  const erstellen = (ausblick: unknown) => erstelleKatalog(JSON.stringify({ ausblick, massnahmen }), "Testkommune", [], { grundlage: "Datierte Grundlage" });
  const gespeichert = leseKatalog(erstellen(folgen));
  assert.deepEqual(gespeichert.ausblick, { grundlage: "Datierte Grundlage", folgen });
  assert.match(exportiereKatalog(gespeichert), /## Ausblick 2040[\s\S]*Datierte Grundlage[\s\S]*Personal: Vertretungen[\s\S]*Leistungen: Terminbedarf[\s\S]*Digitalisierung: Anträge/);
  assert.equal(leseKatalog({ ...gespeichert, ausblick: undefined }).ausblick, undefined);
  for (const unbrauchbar of [undefined, {}, { ...folgen, personal: "15 Stellen fehlen." }, { ...folgen, leistungen: " " }]) {
    const sicher = erstellen(unbrauchbar);
    assert.deepEqual(sicher.ausblick, { grundlage: "Datierte Grundlage", folgen: null });
    assert.deepEqual(sicher.massnahmen, massnahmen);
  }
});

test("a longer name of an area becomes its label; other names are rejected with the name", () => {
  const item = katalog().massnahmen[0];
  for (const [name, label] of [
    ["Strategie und Wirkungsziele", "Strategie und Wirkung"],
    ["Offenheit, Zusammenarbeit und Beteiligung", "Offenheit, Zusammenarbeit, Demokratie"],
    ["Bürger:innen im Mittelpunkt (Service)", "Bürger:innen im Mittelpunkt"],
    ["führung & kultur", "Führung und Kultur"],
  ]) {
    assert.equal(erstelleKatalog(JSON.stringify({ massnahmen: [{ ...item, bereich: name }] }), "Testkommune").massnahmen[0].bereich, label);
  }
  for (const name of ["Digitalisierung", "Kooperation", "Personalentwicklung"]) {
    assert.throws(() => erstelleKatalog(JSON.stringify({ massnahmen: [{ ...item, bereich: name }] }), "Testkommune"), { message: `Unbekannter Maßnahmenbereich: "${name}"` });
  }
});

test("every accepted measure appears once in both grouping and export", () => {
  const massnahmen = ["eigen", "fremd"].flatMap((verantwortung) => ["niedrig", "hoch"].map((aufwand) => ({
    titel: `${verantwortung} ${aufwand}`, beschreibung: "Konkrete Maßnahme", bereich: "Personal", aufwand, verantwortung,
    ...(verantwortung === "fremd" ? { wer: "Amtsleitung", eigener_beitrag: "Vorschlag vorbereiten" } : {}),
  })));
  const accepted = erstelleKatalog("```json\n" + JSON.stringify({ massnahmen }) + "\n```", "Testkommune");
  const groups = gruppiereKatalog(accepted);
  assert.equal(groups.length, 4);
  assert.ok(groups.every((g) => g.massnahmen.length === 1));
  assert.deepEqual(groups.flatMap((g) => g.massnahmen), accepted.massnahmen);
  const exported = exportiereKatalog(accepted);
  for (const m of accepted.massnahmen) assert.equal(exported.split(`### ${m.titel}\n`).length - 1, 1);
  assert.match(exported, /\*\*Entscheidet:\*\* Amtsleitung/);
  assert.match(exported, /\*\*Dein Beitrag:\*\* Vorschlag vorbereiten/);
});

test("a refreshed measure keeps the title of the previous measure it names, each title once", () => {
  const bisherige = [katalog("Lernzeit vereinbaren").massnahmen[0], katalog("Formulare prüfen").massnahmen[0]];
  const neu = (titel: string, bisher_nr?: unknown) => ({ ...katalog(titel).massnahmen[0], ...(bisher_nr === undefined ? {} : { bisher_nr }) });
  const antwort = JSON.stringify({ massnahmen: [neu("Lernzeit fest einplanen", 1), neu("Formulare digital prüfen", "2"), neu("Noch einmal Lernzeit", 1), neu("Neue Maßnahme"), neu("Ungültig", 7), neu("Auch ungültig", 0)] });
  const ergebnis = erstelleKatalog(antwort, "Testkommune", bisherige);
  assert.deepEqual(ergebnis.massnahmen.map((m) => m.titel), ["Lernzeit vereinbaren", "Formulare prüfen", "Noch einmal Lernzeit", "Neue Maßnahme", "Ungültig", "Auch ungültig"]);
  assert.ok(ergebnis.massnahmen.every((m) => !("bisher_nr" in m)), "the number is not stored");
  assert.deepEqual(erstelleKatalog(antwort, "Testkommune").massnahmen.map((m) => m.titel).slice(0, 2), ["Lernzeit fest einplanen", "Formulare digital prüfen"], "a first catalogue keeps the model's titles");
});

test("only selected sources from this request appear, with trusted metadata and previous titles", () => {
  const alt = katalog("Lernzeit vereinbaren");
  const quelle = { art: "Projekt", titel: "Lernen [vor Ort]", url: "https://stadt.example/lernen(1)", datum: "2025-12-04" } as const;
  const web = { art: "Web", titel: "Netzwerk", url: "https://netz.example/fortbildung", datum: "2026-01-02" } as const;
  const m = alt.massnahmen[0];
  const neu = erstelleKatalog(JSON.stringify({ massnahmen: [
    { ...m, titel: "Neuer Titel", bisher_nr: 1, quellen: [web.url, quelle.url, quelle.url, "https://erfunden.example/", { ...quelle, titel: "Fälschung" }] },
    { ...m, quellen: ["javascript:alert(1)", "https://erfunden.example/"] },
  ] }), "Testkommune", [m], { quellen: [quelle, web] });

  assert.deepEqual(neu.massnahmen[0], { ...m, quellen: [quelle, web] });
  assert.deepEqual(neu.massnahmen[1].quellen, []);
  assert.deepEqual(leseKatalog(neu), neu);
  const markdown = exportiereKatalog(neu);
  assert.ok(markdown.includes("[Projekt · Lernen \\[vor Ort\\] (Stand 04.12.2025)](<https://stadt.example/lernen(1)>)"));
  assert.match(markdown, /Netzwerk \(abgerufen am 02\.01\.2026\)/);
  assert.doesNotMatch(markdown, /Keine passende Quelle/);
  assert.equal(markdown.match(/\*\*Quellen\*\*/g)?.length, 1);
  assert.doesNotMatch(markdown, /erfunden|javascript|Fälschung/);
  const mitLink = { ...m, beschreibung: "Siehe [Projekt](https://erfunden.example/)" };
  assert.throws(() => erstelleKatalog(JSON.stringify({ massnahmen: [mitLink] }), "Testkommune"), /Links nur in den Quellen/);
});

test("older catalogues need no sources, but stored links and dates pass the same validation", () => {
  const alt = katalog();
  delete alt.massnahmen[0].quellen;
  assert.deepEqual(leseKatalog(alt), alt);
  assert.doesNotMatch(exportiereKatalog(alt), /Keine passende Quelle|\*\*Quellen\*\*/);
  const quelle = { art: "Förderung", titel: "Förderdatenbank", url: "https://bund.example/", datum: "2025-01-01" };
  for (const quellen of [null, ["https://bund.example/"], [{ ...quelle, datum: "2025-02-29" }], [{ ...quelle, url: "javascript:alert(1)" }]]) {
    assert.throws(() => leseKatalog({ ...alt, massnahmen: [{ ...alt.massnahmen[0], quellen }] }));
  }
});
