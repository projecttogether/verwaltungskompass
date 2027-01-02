import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HINWEISE_DATEI, QUELLEN_DATEI } from "../src/lib/inhalte";
import { ladeKatalogListen } from "../src/lib/katalog-listen";
import { erstelleKatalog } from "../src/lib/massnahmenkatalog";
import { katalog, setzeEnv } from "./fixtures";

const quelle = { art: "Projekt", titel: "Musterprojekt", url: "https://projekt.example/", datum: "2026-12-01" };
const land = { text: "Fragen Sie nach dem Höchstbetrag.", grundlage: { titel: "Erlass" }, geprueft: "2026-12-25", gueltigBis: "2099-01-01" };
const einkauf = { id: "einkauf", titel: "Einkauf", wann: "Software wird gekauft.", text: "Fragen Sie die Vergabestelle.", grundlage: { titel: "Musterregel" }, geprueft: "2026-12-25", laender: { "Schleswig-Holstein": land } };
const TREFFER = "https://treffer.example.org/";
const antwort = JSON.stringify({ massnahmen: [{ ...katalog().massnahmen[0], quellen: [TREFFER, quelle.url, "https://erfunden.example/"], hinweise: ["einkauf", "erfunden"] }] });

test("a reply is matched against the lists its prompt offered, even if the files change meanwhile", (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kompass-listen-"));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  setzeEnv(t, { KOMPASS_INHALTE_DIR: ordner });
  const schreibe = (quellen: object[], hinweise: object[]) => {
    fs.writeFileSync(path.join(ordner, QUELLEN_DATEI), JSON.stringify(quellen));
    fs.writeFileSync(path.join(ordner, HINWEISE_DATEI), JSON.stringify(hinweise));
  };
  const ergebnis = (listen: ReturnType<typeof ladeKatalogListen>, treffer?: Map<string, string>) =>
    erstelleKatalog(antwort, "Testkommune", [], listen.optionen(treffer)).massnahmen[0];

  const ohne = ladeKatalogListen("Testkommune");
  assert.match(ohne.prompt, /^Kuratierte Quellenliste[^\n]*\n\[\]\n\nListe der Prüfhinweise[^\n]*\n\[\]$/);
  assert.equal(ergebnis(ohne).hinweise, undefined, "without a list, a missing note must not look like a checked one");

  schreibe([quelle], [einkauf]);
  const flensburg = ladeKatalogListen("Flensburg, Stadt (Schleswig-Holstein)");
  const unbekannt = ladeKatalogListen("Testkommune");
  schreibe([], []);
  assert.ok(flensburg.prompt.includes(JSON.stringify([quelle])));
  assert.ok(flensburg.prompt.endsWith(JSON.stringify([{ id: "einkauf", titel: "Einkauf", wann: einkauf.wann }])));
  const m = ergebnis(flensburg, new Map([[TREFFER, "Treffer"]]));
  assert.deepEqual(m.quellen!.map((q) => [q.art, q.url]), [["Projekt", quelle.url], ["Web", TREFFER]], "operator entries come first");
  assert.deepEqual(m.hinweise!.map((h) => [h.id, h.land?.text]), [["einkauf", land.text]]);
  assert.deepEqual(ergebnis(unbekannt).quellen, [quelle], "web addresses count only as hits of this reply");
  assert.equal(ergebnis(unbekannt).hinweise![0].land, undefined);

  assert.deepEqual(ergebnis(ladeKatalogListen("Testkommune")).hinweise, [], "an empty list still counts as a list");
});
