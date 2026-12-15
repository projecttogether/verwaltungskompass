"use client";

import { EBENEN, KATEGORIEN, FRAGEN, getFrageText, generiereEinschaetzung, type Kategorie } from "@/lib/reifegrad-model";
import { materialPasst, schaetzung } from "@/lib/umsetzung";
import { ausblickZeilen, zeitplan, gruppiereKatalog, type Katalog } from "@/lib/massnahmenkatalog";
import { quellenZeilen } from "@/lib/katalog-quellen";
import { ergebnis, type BewertungStand } from "@/lib/bewertung";
import { radarDaten, SKALA } from "./radar-daten";
import { kurzName } from "./kommune-input";

/**
 * The assessment a PDF describes. The export derives the score and the answer wording
 * for the assessed level itself, as saved assessments do, so callers cannot pass stale
 * or mismatched values.
 */
export type ExportStand = Pick<BewertungStand, "kontext" | "antworten" | "katalog" | "material">;

function h2rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function scoreColor(pct: number): string {
  if (pct < 30) return "#dc2626";
  if (pct < 50) return "#ea580c";
  if (pct < 70) return "#ca8a04";
  if (pct < 85) return "#16a34a";
  return "#0284c7";
}

function heute() {
  return new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" });
}

async function loadFontBase64(url: string): Promise<string> {
  const resp = await fetch(url);
  const buf = await resp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function svgToPng(svgUrl: string, pxW: number, pxH: number): Promise<string> {
  const resp = await fetch(svgUrl);
  const svgText = await resp.text();
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = pxW;
    canvas.height = pxH;
    const ctx = canvas.getContext("2d");
    if (!ctx) { reject(new Error("no canvas")); return; }
    const img = new Image();
    const blob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      ctx.drawImage(img, 0, 0, pxW, pxH);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("svg load failed")); };
    img.src = url;
  });
}

async function exportPDF(stand: ExportStand, erklaerungen: Record<string, string>, produktname: string, vollbericht: boolean) {
  const { kontext, antworten, katalog } = stand;
  const score = ergebnis(stand);
  // Only the place name: district, state and suffixes like ", Stadt" made titles run under the logo.
  const ort = kontext.orgName ? kurzName(kontext.orgName) : "";
  const dateiOrt = (ort || "Kommune").replace(/\s+/g, "-");
  const mod = await import("jspdf").catch(() => import("jspdf"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const JsPDF = (mod as any).jsPDF ?? (mod as any).default;
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  // Load brand font (Rubik only)
  let hasRubik = false;
  try {
    const [reg, bold] = await Promise.all([
      loadFontBase64("/fonts/Rubik-Regular.ttf"),
      loadFontBase64("/fonts/Rubik-Bold.ttf"),
    ]);
    doc.addFileToVFS("Rubik-Regular.ttf", reg);
    doc.addFont("Rubik-Regular.ttf", "Rubik", "normal");
    doc.addFileToVFS("Rubik-Bold.ttf", bold);
    doc.addFont("Rubik-Bold.ttf", "Rubik", "bold");
    hasRubik = true;
  } catch { /* Helvetica fallback */ }

  // Load logo
  let logoPng: string | null = null;
  try { logoPng = await svgToPng("/marke/logo-dunkel.svg", 1284, 576); } catch { /* no logo */ }

  const FONT = hasRubik ? "Rubik" : "helvetica";
  const W = 210;
  const M = 15;
  const CW = W - M * 2;
  let y = 0;

  const setC = (hex: string) => { const [r, g, b] = h2rgb(hex); doc.setTextColor(r, g, b); };
  const setF = (hex: string) => { const [r, g, b] = h2rgb(hex); doc.setFillColor(r, g, b); };
  const setD = (hex: string) => { const [r, g, b] = h2rgb(hex); doc.setDrawColor(r, g, b); };
  const rb = (bold = false) => doc.setFont(FONT, bold ? "bold" : "normal");

  let isFirstPage = true;

  function needBreak(h: number) {
    if (y + h > 277) {
      doc.addPage();
      isFirstPage = false;
      y = M; // top margin on new pages
    }
  }

  function bar(x: number, yb: number, w: number, pct: number, color: string) {
    setF("#e4e8f2"); doc.rect(x, yb, w, 3, "F");
    if (pct > 0) { setF(color); doc.rect(x, yb, Math.max(w * pct / 100, 1), 3, "F"); }
  }

  // Logo top right — only on first page
  function pageHeader() {
    if (isFirstPage) {
      if (logoPng) {
        doc.addImage(logoPng, "PNG", W - M - 52.6, 8, 52.6, 23.6);
      } else {
        rb(true); doc.setFontSize(10); setC("#A087FE");
        doc.text(produktname, W - M, 14, { align: "right" });
      }
    }
    if (isFirstPage) y = 14; // logo height; subsequent pages keep their y
  }

  // Main section heading (large, with grey underline)
  function mainHeading(title: string) {
    needBreak(16);
    rb(true); doc.setFontSize(15); setC("#111827");
    doc.text(title, M, y);
    y += 3;
    setD("#d1d5db"); doc.setLineWidth(0.5);
    doc.line(M, y, M + CW, y);
    y += 8;
  }

  // Sub-heading (smaller, NO underline)
  function subHeading(title: string) {
    needBreak(12);
    rb(true); doc.setFontSize(12); setC("#111827");
    doc.text(title, M, y);
    y += 7;
  }

  // ── PAGE HEADER + COVER ─────────────────────────────────
  pageHeader();

  // Label (small, grey — no allcaps)
  rb(); doc.setFontSize(7.5); setC("#9ca3af");
  doc.text(`${produktname} · ${!score ? "Maßnahmenkatalog" : vollbericht ? "Vollständiger Bericht" : "Auswertung"}`, M, y);
  y += 8;

  // Kommune (largest font), kept left of the logo: shrink to 16 pt, then wrap.
  const titelBreite = logoPng ? W - M - 52.6 - 6 - M : CW;
  rb(true); setC("#111827");
  let titelGroesse = 24;
  doc.setFontSize(titelGroesse);
  const titel = ort || "Ihre Kommune";
  while (titelGroesse > 16 && doc.getTextWidth(titel) > titelBreite) doc.setFontSize(--titelGroesse);
  const titelZeilen: string[] = doc.splitTextToSize(titel, titelBreite);
  doc.text(titelZeilen, M, y);
  y += 8 + (titelZeilen.length - 1) * titelGroesse * 0.42;

  // Position + Funktion
  const sub = [kontext.positionFachbereich, kontext.funktion, !score && EBENEN[kontext.ebene].label].filter(Boolean).join(" · ");
  if (sub) {
    rb(); doc.setFontSize(9); setC("#6b7280");
    doc.text(sub, M, y);
    y += 5;
  }

  // Datum
  rb(); doc.setFontSize(8.5); setC("#9ca3af");
  doc.text(heute(), M, y);
  y += 6;

  // Thick dark divider
  setF("#00125A"); doc.rect(M, y, CW, 1.5, "F");
  y += 16; // FIX 1: more space after thick divider

  if (!score) {
    if (vollbericht && katalog) {
      schreibeKatalog(katalog);
      doc.save(`Massnahmenkatalog-${dateiOrt}.pdf`);
    }
    return;
  }

  // ── HAUPTÜBERSCHRIFT ────────────────────────────────────
  mainHeading("Ergebnis der Modernisierungsreifegradbewertung");

  // ── SCORE SECTION IN BOX ────────────────────────────────
  const pctColor = scoreColor(score.prozent);
  const einschaetzung = generiereEinschaetzung(score);
  const BM = M + 6; // box inner left margin
  const BCW = CW - 12; // box content width

  rb(); doc.setFontSize(9.5);
  const einschaetzungLines: string[] = doc.splitTextToSize(einschaetzung, BCW);
  // Actual jsPDF line height: lineHeightFactor(1.15) * fontSize / scaleFactor(pt→mm)
  const ELH = (1.15 * 9.5) / 2.8346;

  const radarHoehe = 58;
  const boxHoehe = 6 + 7 + 5 + 8 + radarHoehe + einschaetzungLines.length * ELH + 3 + 3;
  needBreak(boxHoehe);
  const boxTop = y;
  setF("#f8f9fc");
  doc.roundedRect(M, y, CW, boxHoehe, 3, 3, "F");
  y += 6;

  // "52% ist Ihr Modernisierungsreifegrad" — 13pt, smaller than mainHeading 15pt
  rb(true); doc.setFontSize(13);
  setC(pctColor);
  doc.text(`${score.prozent}%`, BM, y);
  const pctW = doc.getTextWidth(`${score.prozent}%`);
  setC("#111827");
  doc.text(" ist Ihr Modernisierungsreifegrad", BM + pctW, y);
  y += 7;

  // "Das sind X von Y erreichbaren Punkten"
  rb(); doc.setFontSize(9.5); setC("#374151");
  doc.text(
    doc.splitTextToSize(`Das sind ${score.gesamtScore} von ${score.maxScore} erreichbaren Punkten`, BCW),
    BM, y
  );
  y += 5;

  // Balken
  bar(BM, y, BCW, score.prozent, pctColor);
  y += 8;

  // Vector radar and selectable legend, kept together with the summary.
  const { achsen, netz, flaeche } = radarDaten(score);
  const cx = BM + 28;
  const cy = y + 25;
  const faktor = 0.2;
  const mint = "#087563";
  const tief = "#9a4500";
  const gitter = "#a0aec8";
  function polygon(punkte: [number, number][], stil: string) {
    const schritte = punkte.slice(1).map(([x, y], i) => [x - punkte[i][0], y - punkte[i][1]]);
    doc.lines(schritte, cx + punkte[0][0] * faktor, cy + punkte[0][1] * faktor, [faktor, faktor], stil, true);
  }
  if (flaeche) { setF("#beeadf"); polygon(flaeche, "F"); }
  doc.setLineWidth(0.25); setD(gitter);
  for (const ring of netz) polygon(ring, "S");
  for (const a of achsen) {
    setD(a.tief ? tief : gitter);
    doc.line(cx, cy, cx + a.ende[0] * faktor, cy + a.ende[1] * faktor);
  }
  if (flaeche) {
    setD(mint); doc.setLineWidth(0.6);
    polygon(flaeche, "S");
  }
  achsen.forEach((a, i) => {
    const farbe = a.tief ? tief : mint;
    const zeile = y + 6 + i * 10;
    if (a.punkt) {
      const x = cx + a.punkt[0] * faktor;
      const py = cy + a.punkt[1] * faktor;
      setD(farbe); setF(farbe); doc.setLineWidth(0.8);
      if (!flaeche) doc.line(cx, cy, x, py);
      doc.circle(x, py, a.tief ? 1.5 : 1, "F");
    }
    rb(true); doc.setFontSize(9.5); setC(a.wert === null ? "#64748b" : farbe);
    doc.text(a.teil, cx + a.buchstabe[0] * faktor, cy + a.buchstabe[1] * faktor + 1.2, { align: "center" });
    doc.text(a.teil, BM + 66, zeile);
    setC(a.tief ? tief : "#111827");
    doc.text(a.wert === null ? "–" : `${a.wert} %`, BM + BCW, zeile, { align: "right" });
    rb(a.tief); doc.text(a.label, BM + 73, zeile);
    if (a.tief) {
      rb(); doc.setFontSize(8);
      doc.text("Niedrigster Wert", BM + 73, zeile + 3.5);
    }
  });
  rb(); doc.setFontSize(8); setC("#475569");
  doc.text(SKALA, cx, y + 51, { align: "center" });
  if (!flaeche) doc.text("– Keine Fragen beantwortet", BM + BCW, y + 52, { align: "right" });
  y += radarHoehe;

  // Gesamteinschätzung
  rb(); doc.setFontSize(9.5); setC("#1f2937");
  doc.text(einschaetzungLines, BM, y);
  y += einschaetzungLines.length * ELH + 3; // ein Absatz zur Fragen-Zeile

  // Anzahl beantworteter Fragen
  rb(); doc.setFontSize(8.5); setC("#475569");
  doc.text(`${score.beantworteteFragen} von ${score.gesamtFragen} Fragen beantwortet · ${score.gesamtFragen - score.beantworteteFragen} übersprungen`, BM, y);
  y += 3; // bottom padding — box endet hier

  setD("#dce3f2"); doc.setLineWidth(0.5);
  doc.roundedRect(M, boxTop, CW, y - boxTop, 3, 3, "D");

  y += 8; // spacing after box

  // ── ERGEBNIS NACH BEREICHEN (Sub-Heading, kein Strich) ──
  subHeading("Ergebnis nach Bereichen");

  for (const kat of Object.keys(KATEGORIEN) as Kategorie[]) {
    const ks = score.kategorieScores[kat];
    if (!ks) continue;
    const nichtBeantwortet = ks.beantwortet === 0;
    const erkl = nichtBeantwortet
      ? "Keine Fragen in diesem Bereich beantwortet — keine Auswertung möglich."
      : (erklaerungen[kat] || KATEGORIEN[kat].beschreibung);
    rb(); doc.setFontSize(9);
    const erklLines: string[] = doc.splitTextToSize(erkl, CW);
    needBreak(6 + erklLines.length * 4.3);
    rb(true); doc.setFontSize(10.5); setC("#111827");
    doc.text(KATEGORIEN[kat].label, M, y);
    if (!nichtBeantwortet) {
      setC(scoreColor(ks.prozent));
      doc.text(`${ks.prozent}%`, M + CW, y, { align: "right" });
    }
    y += 5;
    rb(); doc.setFontSize(9); setC("#374151");
    doc.text(erklLines, M, y);
    y += erklLines.length * 4.3 + 5;
  }

  // ── VOLLBERICHT: MASSNAHMENKATALOG ──────────────────────
  if (vollbericht && katalog) {
    doc.addPage(); isFirstPage = false; y = M; pageHeader(); y += 6;
    schreibeKatalog(katalog);
  }

  function schreibeKatalog(katalog: Katalog) {
    mainHeading("Modernisierungs-Maßnahmenkatalog");

    function absatz(text: string, fett = false) {
      rb(fett); doc.setFontSize(9);
      const zeilen: string[] = doc.splitTextToSize(text, CW - 9);
      needBreak(zeilen.length * 4.3 + (fett ? 8 : 2));
      rb(fett); doc.setFontSize(9); setC("#374151");
      doc.text(zeilen, M + 6, y);
      y += zeilen.length * 4.3 + 2;
    }

    subHeading("Vorgeschlagene Reihenfolge · erste Meilensteine");
    for (const { zeit, massnahmen } of zeitplan(katalog)) {
      absatz(zeit, true);
      for (const m of massnahmen) absatz(m.titel);
    }
    y += 4;
    if (katalog.ausblick) {
      subHeading("Ausblick 2040");
      rb(); doc.setFontSize(9.5); setC("#374151");
      for (const zeile of ausblickZeilen(katalog.ausblick)) {
        const lines: string[] = doc.splitTextToSize(zeile, CW);
        needBreak(lines.length * 4.3);
        doc.text(lines, M, y);
        y += lines.length * 4.3 + 2;
      }
      y += 4;
    }

    const GC: Record<string, string> = {
      "eigen-niedrig": "#16a34a", "eigen-hoch": "#2563eb",
      "fremd-niedrig": "#d97706", "fremd-hoch": "#ea580c",
    };

    for (const gruppe of gruppiereKatalog(katalog)) {
      if (!gruppe.massnahmen.length) continue;
      needBreak(14);
      const gc = GC[gruppe.id] ?? "#374151";

      rb(true); doc.setFontSize(10.5); setC(gc);
      doc.text(gruppe.label, M, y);
      y += 7;

      for (const m of gruppe.massnahmen) {
        rb(); doc.setFontSize(9.5);
        const titelLines: string[] = doc.splitTextToSize(`${m.titel} (${m.bereich})`, CW - 9);
        const descLines: string[] = doc.splitTextToSize(m.beschreibung, CW - 9);
        const beitragLines: string[] = (m.verantwortung === "fremd" && m.eigener_beitrag)
          ? doc.splitTextToSize(`Eigener Beitrag: ${m.eigener_beitrag}`, CW - 9) : [];
        doc.setFontSize(8.5);
        const quellen = quellenZeilen(m.quellen).flatMap(({ text, url }) => {
          const zeilen: string[] = doc.splitTextToSize(url ? `Quelle: ${text} · ${new URL(url).hostname}` : text, CW - 9);
          return zeilen.map((zeile) => ({ zeile, url }));
        });
        const h = titelLines.length * 4.8 + descLines.length * 4.3 + beitragLines.length * 4.3 + quellen.length * 4.3 + 8;
        needBreak(h);

        const [r, g, b] = h2rgb(gc);
        doc.setFillColor(r, g, b);
        doc.rect(M, y - 1, 2.5, h - 2, "F");

        rb(true); doc.setFontSize(9.5); setC("#111827");
        doc.text(titelLines, M + 6, y + 3.5);
        let my = y + 3.5 + titelLines.length * 4.8;

        rb(); doc.setFontSize(9); setC("#374151");
        doc.text(descLines, M + 6, my);
        my += descLines.length * 4.3;

        if (beitragLines.length) {
          doc.setFontSize(8.5); setC("#6b7280");
          doc.text(beitragLines, M + 6, my + 1);
          my += beitragLines.length * 4.3;
        }
        doc.setFontSize(8.5);
        for (const { zeile, url } of quellen) {
          setC(url ? "#15498c" : "#6b7280");
          if (url) doc.textWithLink(zeile, M + 6, my + 1, { url });
          else doc.text(zeile, M + 6, my + 1);
          my += 4.3;
        }
        y = my + 6;
        const plan = stand.material?.find(e => materialPasst(e, m, kontext))?.plan;
        if (plan) {
          absatz("Umsetzungsplan", true);
          plan.schritte.forEach((s, i) => absatz(`${i + 1}. ${s.wann} · ${s.wer}: ${s.aufgabe}`));
          absatz("Aufwand und Nutzen · KI-Schätzung", true);
          for (const [titel, wert] of schaetzung(plan)) absatz(`${titel}: ${wert}`);
          y += 4;
        }
      }
      y += 3;
    }
  }

  // ── VOLLBERICHT: FRAGEN ─────────────────────────────────
  if (vollbericht) {
    doc.addPage(); isFirstPage = false; y = M; pageHeader(); y += 6;
    mainHeading("Ihre Antworten zu den Reifegradfragen");

    for (const frage of FRAGEN) {
      const idx = antworten[frage.id];
      const answered = idx !== undefined;
      rb(); doc.setFontSize(9);
      const metaLines: string[] = doc.splitTextToSize(
        `Frage ${frage.nummer} · ${frage.teilLabel} · ${frage.titel}`, CW
      );
      // Antwortnummer: gleiche Größe und Farbe wie Antworttext
      const antwortText = answered ? `${idx + 1}. ${getFrageText(frage, kontext.ebene).optionen[idx]}` : "Übersprungen";
      const aLines: string[] = doc.splitTextToSize(antwortText, CW - 2);
      needBreak(metaLines.length * 4.8 + aLines.length * 4.8 + 7);

      rb(true); doc.setFontSize(9); setC("#374151");
      doc.text(metaLines, M, y);
      y += metaLines.length * 4.8 + 1;

      rb(); doc.setFontSize(9); setC(answered ? "#111827" : "#9ca3af");
      doc.text(aLines, M + 2, y);
      y += aLines.length * 4.8;

      setD("#e5e7eb"); doc.setLineWidth(0.3);
      doc.line(M, y + 2, M + CW, y + 2);
      y += 7;
    }
  }

  const filename = vollbericht
    ? `Reifegrad-Vollbericht-${dateiOrt}.pdf`
    : `Reifegrad-Ergebnis-${dateiOrt}.pdf`;

  doc.save(filename);
}

/** Result PDF: score, level and category explanations. */
export async function exportiereErgebnis(stand: ExportStand, erklaerungen: Record<string, string>, produktname: string) {
  await exportPDF(stand, erklaerungen, produktname, false);
}

/** The catalogue alone for direct advice, otherwise the full report including results and answers. */
export async function exportiereVollbericht(stand: ExportStand, erklaerungen: Record<string, string>, produktname: string) {
  await exportPDF(stand, erklaerungen, produktname, true);
}
