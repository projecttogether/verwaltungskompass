import test from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { leseBewertungStand } from "../src/lib/bewertung";
import { zeitplan } from "../src/lib/massnahmenkatalog";
import { massnahmeSchema, vorlageSchema } from "../src/lib/umsetzung";
import { vorlageDatei } from "../src/lib/vorlage-export";
import { beispielStand } from "./konto-fixtures";
import { katalog, plan, vorlage } from "./fixtures";

test("the immediate overview orders by effort and decision authority, keeping all suggestions", () => {
  const k = katalog();
  const m = k.massnahmen[0];
  const fremd = { ...m, verantwortung: "fremd" as const, wer: "Rat", eigener_beitrag: "Vorschlag einreichen" };
  k.massnahmen = [{ ...fremd, aufwand: "hoch" }, fremd, m, { ...m, aufwand: "hoch" }];
  assert.deepEqual(zeitplan(k).map(g => [g.zeit, ...g.massnahmen.map(x => k.massnahmen.indexOf(x))]), [
    ["Erste 4 Wochen", 2], ["Bis Monat 3", 1, 3], ["Bis Monat 12", 0],
  ]);
});

test("plans and rectangular, plain text drafts survive a saved assessment", () => {
  const stand = beispielStand({ katalog: katalog() });
  const material = [{ massnahme: massnahmeSchema.parse(stand.katalog!.massnahmen[0]), kontext: stand.kontext, plan, vorlage }];
  assert.deepEqual(leseBewertungStand({ ...stand, material }).material, material);
  assert.throws(() => leseBewertungStand({ ...stand, material: [{ ...material[0], plan: { ...plan, sicherheit: "100 %" } }] }));
  assert.ok(!vorlageSchema.safeParse({ ...vorlage, spalten: ["A", "B", "C"] }).success);
  for (const titel of ["https://example.org", "name@example.org", "+49 111 1234567", "a\0b"]) {
    assert.ok(!vorlageSchema.safeParse({ ...vorlage, titel }).success);
  }
});

test("editable downloads mark drafts and keep even formula-shaped content inert", async () => {
  const v = { ...vorlage, titel: "A & B <C>", zeilen: [["=1+2", "Leitung"], ...vorlage.zeilen] };
  for (const format of ["docx", "xlsx"] as const) {
    const datei = vorlageDatei(v, format);
    const teile = unzipSync(new Uint8Array(await datei.arrayBuffer()));
    const xml = strFromU8(teile[format === "docx" ? "word/document.xml" : "xl/worksheets/sheet1.xml"]);
    assert.match(xml, /ENTWURF/);
    assert.match(xml, /A &amp; B &lt;C&gt;/);
    assert.match(xml, />=1\+2</);
    assert.doesNotMatch(xml, /<f>/);
    assert.match(xml, format === "docx" ? /<w:tbl>/ : /t="inlineStr"/);
  }
});
