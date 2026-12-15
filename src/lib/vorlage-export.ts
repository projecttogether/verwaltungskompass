import { strToU8, zipSync } from "fflate";
import type { Vorlage } from "./umsetzung";

// A small Office Open XML package. User content is always a text node, never
// a relationship, formula, file name or markup.
const NS = "http://schemas.openxmlformats.org";
const OFFICE = NS + "/officeDocument/2006/relationships";
const MIME = "application/vnd.openxmlformats-officedocument.";
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function beziehungen(...ziele: [string, string][]) {
  const links = ziele.map(([art, ziel], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${art}" Target="${ziel}"/>`);
  return `<Relationships xmlns="${NS}/package/2006/relationships">${links.join("")}</Relationships>`;
}

function word(v: Vorlage) {
  const absatz = (text: string, groesse = 21, fett = false) => `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr>${fett ? "<w:b/>" : ""}<w:color w:val="00125A"/><w:sz w:val="${groesse}"/></w:rPr><w:t>${xml(text)}</w:t></w:r></w:p>`;
  const breite = Math.floor(9600 / v.spalten.length);
  const rahmen = ["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="single" w:sz="5" w:color="B5C4D8"/>`).join("");
  const zeilen = [v.spalten, ...v.zeilen].map((z, i) => `<w:tr>
    <w:trPr><w:cantSplit/>${i ? "" : "<w:tblHeader/>"}</w:trPr>
    ${z.map(t => `<w:tc><w:tcPr><w:tcW w:w="${breite}" w:type="dxa"/><w:shd w:fill="${i ? "FFFFFF" : "C5F1E6"}"/></w:tcPr>${absatz(t, 20, !i)}</w:tc>`).join("")}
  </w:tr>`).join("");
  return `<w:document xmlns:w="${NS}/wordprocessingml/2006/main"><w:body>
    ${absatz("ENTWURF · Bitte vor Verwendung anpassen", 19, true)}
    ${absatz(v.titel, 32, true)}${absatz(v.anleitung)}
    <w:tbl><w:tblPr><w:tblBorders>${rahmen}</w:tblBorders></w:tblPr>
    <w:tblGrid>${v.spalten.map(() => `<w:gridCol w:w="${breite}"/>`).join("")}</w:tblGrid>${zeilen}</w:tbl>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>
  </w:body></w:document>`;
}

const TABELLE = NS + "/spreadsheetml/2006/main";
function excel(v: Vorlage) {
  const letzte = String.fromCharCode(64 + v.spalten.length);
  const zeilen = [[`ENTWURF · ${v.titel}`], [v.anleitung], v.spalten, ...v.zeilen];
  // Excel interprets _xNNNN_ escapes even inside inline strings.
  const wert = (s: string) => xml(s.replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_"));
  // Auto-fit skips merged cells, so reserve space for wrapped headings.
  const hoehe = (text: string) => 21 * Math.ceil(text.length / (v.spalten.length * 28));
  return `<worksheet xmlns="${TABELLE}">
    <cols><col min="1" max="${v.spalten.length}" width="38" customWidth="1"/></cols>
    <sheetData>${zeilen.map((z, i) => `<row r="${i + 1}"${i < 2 ? ` ht="${hoehe(z[0])}" customHeight="1"` : ""}>${z.map((t, j) =>
      `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr" s="${i === 0 || i === 2 ? 2 : 1}"><is><t>${wert(t)}</t></is></c>`).join("")}</row>`).join("")}</sheetData>
    <mergeCells count="2"><mergeCell ref="A1:${letzte}1"/><mergeCell ref="A2:${letzte}2"/></mergeCells>
  </worksheet>`;
}

const stile = `<styleSheet xmlns="${TABELLE}">
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FF00125A"/><sz val="12"/><name val="Calibri"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC5F1E6"/></patternFill></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3"><xf xfId="0"/><xf xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1"/></xf></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function vorlageDatei(v: Vorlage, format: "docx" | "xlsx") {
  const dokument = format === "docx";
  const pfad = dokument ? "word/document.xml" : "xl/workbook.xml";
  const typ = MIME + (dokument ? "wordprocessingml.document" : "spreadsheetml.sheet");
  const teile = { [pfad]: typ + ".main+xml" };
  const dateien: Record<string, string> = { "_rels/.rels": beziehungen(["officeDocument", pfad]) };
  if (dokument) dateien[pfad] = word(v);
  else {
    dateien[pfad] = `<workbook xmlns="${TABELLE}" xmlns:r="${OFFICE}"><sheets><sheet name="Entwurf" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    dateien["xl/_rels/workbook.xml.rels"] = beziehungen(["worksheet", "worksheets/sheet1.xml"], ["styles", "styles.xml"]);
    dateien["xl/worksheets/sheet1.xml"] = excel(v);
    dateien["xl/styles.xml"] = stile;
    teile["xl/worksheets/sheet1.xml"] = MIME + "spreadsheetml.worksheet+xml";
    teile["xl/styles.xml"] = MIME + "spreadsheetml.styles+xml";
  }
  dateien["[Content_Types].xml"] = `<Types xmlns="${NS}/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    ${Object.entries(teile).map(([teil, art]) => `<Override PartName="/${teil}" ContentType="${art}"/>`).join("")}</Types>`;
  const bytes = zipSync(Object.fromEntries(Object.entries(dateien).map(([name, inhalt]) => [name, strToU8(inhalt)])));
  return new Blob([new Uint8Array(bytes)], { type: typ });
}
