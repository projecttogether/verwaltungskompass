import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fehlendeInhalte, HINWEISE_DATEI, lesePruefhinweise, meldeInhalte } from "../src/lib/inhalte";
import { erstelleKatalog, exportiereKatalog, leseKatalog, mitHinweisen } from "../src/lib/massnahmenkatalog";
import { HINWEIS_FUSSNOTE, hinweisAuswahl, hinweisListe, hinweisZeilen, waehleHinweise } from "../src/lib/pruefhinweise";
import { katalog, setzeEnv } from "./fixtures";

const grundlage = { titel: "Musterregel", url: "https://recht.example/regel" };
const liste = hinweisListe.parse([
  {
    id: "einkauf", titel: "Einkauf", wann: "Software wird gekauft.", text: "Fragen Sie die Vergabestelle.", grundlage, geprueft: "2026-12-25",
    laender: { Bayern: { text: "Fragen Sie nach dem Höchstbetrag.", grundlage: { ...grundlage, url: "https://bayern.example/" }, geprueft: "2026-12-25", gueltigBis: "2027-06-30" } },
  },
  { id: "personalrat", titel: "Personalrat", wann: "Beschäftigte werden befragt.", text: "Fragen Sie den Personalrat.", grundlage: { titel: "Landesgesetz" }, geprueft: "2026-12-25" },
]);
const massnahme = katalog().massnahmen[0];
const erstellen = (hinweise: unknown, land?: string) => erstelleKatalog(JSON.stringify({ massnahmen: [{ ...massnahme, hinweise }] }), "Testkommune", [], { hinweise: (auswahl) => waehleHinweise(auswahl, liste, land) });

test("the repository's check notes are valid and cover purchasing in every state", (t) => {
  setzeEnv(t, { KOMPASS_INHALTE_DIR: undefined });
  const hinweise = lesePruefhinweise()!;
  assert.deepEqual(hinweise.map((h) => h.id), ["einkauf", "personalrat", "online-dienst", "datenschutz", "it-sicherheit", "stellen", "zusammenarbeit", "ki"]);
  assert.equal(Object.keys(hinweise[0].laender).length, 16);
  // Amounts go stale and sound like advice; the linked source states them.
  for (const h of hinweise) for (const text of [h.text, ...Object.values(h.laender).map((l) => l.text)]) {
    assert.doesNotMatch(text, /€|Euro|§|\bdürfen\b|zulässig|rechtssicher/i, text);
  }
});

test("the model only picks known IDs; texts and links come from the operator's list", () => {
  assert.deepEqual(hinweisAuswahl(liste)[0], { id: "einkauf", titel: "Einkauf", wann: "Software wird gekauft." });
  const [m] = erstellen(["personalrat", "erfunden", "einkauf", "einkauf", { id: "einkauf", text: "Erfunden" }], "Bayern").massnahmen;
  assert.deepEqual(m.hinweise!.map((h) => h.id), ["einkauf", "personalrat"]);
  assert.equal(m.hinweise![0].land!.text, "Fragen Sie nach dem Höchstbetrag.");
  assert.ok(!("wann" in m.hinweise![0]) && !("laender" in m.hinweise![0]));
  for (const unbrauchbar of [undefined, null, "einkauf", {}]) assert.deepEqual(erstellen(unbrauchbar).massnahmen[0].hinweise, []);
  for (const land of [undefined, "Hessen", "Atlantis"]) assert.equal(erstellen(["einkauf"], land).massnahmen[0].hinweise![0].land, undefined);
  // Without an operator list, notes in the reply are ignored.
  const ohne = erstelleKatalog(JSON.stringify({ massnahmen: [{ ...massnahme, hinweise: ["einkauf"] }] }), "Testkommune");
  assert.equal(ohne.massnahmen[0].hinweise, undefined);
  assert.equal(mitHinweisen(ohne), false);
});

test("a state line disappears after its date, also in saved catalogues; the general text stays", () => {
  const gespeichert = leseKatalog(JSON.parse(JSON.stringify(erstellen(["einkauf"], "Bayern"))));
  const zeilen = (tag: string) => hinweisZeilen(gespeichert.massnahmen[0].hinweise, tag)[0];
  assert.equal(zeilen("2027-06-30").text, "Fragen Sie die Vergabestelle. Fragen Sie nach dem Höchstbetrag.");
  assert.equal(zeilen("2027-06-30").grundlagen.length, 2);
  assert.equal(zeilen("2027-07-01").text, "Fragen Sie die Vergabestelle.");
  assert.deepEqual(zeilen("2027-07-01").grundlagen, [{ text: "Grundlage: Musterregel (Quelle geprüft am 25.12.2026)", url: "https://recht.example/regel" }]);
});

test("stored notes are validated and older catalogues stay valid", () => {
  const k = erstellen(["einkauf"]);
  for (const fehler of [{ grundlage: { titel: "X", url: "javascript:alert(1)" } }, { text: "" }, { extra: true }]) {
    const hinweise = [{ ...k.massnahmen[0].hinweise![0], ...fehler }];
    assert.throws(() => leseKatalog({ ...k, massnahmen: [{ ...k.massnahmen[0], hinweise }] }));
  }
  assert.equal(leseKatalog(katalog()).massnahmen[0].hinweise, undefined);
});

test("the export names the notes, their sources and that they are no legal advice", () => {
  const text = exportiereKatalog(erstellen(["einkauf", "personalrat"]));
  assert.ok(text.includes(`> ${HINWEIS_FUSSNOTE}`));
  assert.match(text, /\*\*Vor dem Start klären\*\*\n- \*\*Einkauf:\*\* Fragen Sie die Vergabestelle\.\n {2}- \[Grundlage: Musterregel \(Quelle geprüft am 25\.12\.2026\)\]\(<https:\/\/recht\.example\/regel>\)\n- \*\*Personalrat:\*\*/);
  // A missing note must not look like clearance.
  assert.ok(exportiereKatalog(erstellen([])).includes(HINWEIS_FUSSNOTE));
  assert.ok(!exportiereKatalog(katalog()).includes(HINWEIS_FUSSNOTE));
});

test("the list is optional, validated as a whole, and expired state lines are reported at start", (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kompass-hinweise-"));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  setzeEnv(t, { KOMPASS_INHALTE_DIR: ordner });
  const gemeldet = () => fehlendeInhalte().some((name) => name.includes(HINWEISE_DATEI));
  assert.equal(lesePruefhinweise(), null);
  assert.equal(gemeldet(), false);
  const [einkauf] = liste;
  const land = einkauf.laender.Bayern!;
  for (const unbrauchbar of [[einkauf, einkauf], [{ ...einkauf, extra: 1 }], [{ ...einkauf, laender: { Atlantis: land } }], [{ ...einkauf, geprueft: "2999-01-01" }], {}]) {
    fs.writeFileSync(path.join(ordner, HINWEISE_DATEI), JSON.stringify(unbrauchbar));
    assert.equal(lesePruefhinweise(), null);
    assert.equal(gemeldet(), true);
  }
  fs.writeFileSync(path.join(ordner, HINWEISE_DATEI), JSON.stringify([{ ...einkauf, laender: { Bayern: { ...land, gueltigBis: "2026-12-01" } } }]));
  const warnungen: string[] = [];
  t.mock.method(console, "warn", (text: string) => { warnungen.push(text); });
  t.mock.method(console, "info", () => {});
  meldeInhalte();
  assert.ok(warnungen.some((w) => w.includes("Einkauf (Bayern)")));
});
