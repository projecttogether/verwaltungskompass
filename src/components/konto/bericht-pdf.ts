"use client";

import { h2rgb, heute, neuesPdf, scoreColor } from "@/components/pdf-grundlage";
import type { Bericht, BerichtTeil, BerichtText } from "@/lib/bericht";
import { quellenZeilen } from "@/lib/katalog-quellen";
import { formatiereDatumZeit } from "@/lib/konto-browser";
import { gruppiereKatalog, mitHinweisen } from "@/lib/massnahmenkatalog";
import { HINWEIS_FUSSNOTE, HINWEIS_TITEL, hinweisZeilen } from "@/lib/pruefhinweise";
import { fehlendText } from "./bericht-werte";
import { FRAGEBOGEN_VERSION } from "@/lib/reifegrad-model";

/** The combined report as shown on the page. The numbers come from the server's report, never from the AI text. */
export async function exportiereBericht(bericht: Bericht, text: BerichtText | null, produktname: string) {
  const { doc, FONT, logoPng } = await neuesPdf();
  const M = 15;
  const CW = 180;
  let y = 14;
  const farbe = (hex: string) => doc.setTextColor(...h2rgb(hex));
  const flaeche = (hex: string) => doc.setFillColor(...h2rgb(hex));
  const platz = (h: number) => { if (y + h > 282) { doc.addPage(); y = 20; } };
  function schreibe(inhalt: string, { groesse = 9.5, fett = false, hex = "#1f2937", breite = CW, x = M, abstand = 2 } = {}) {
    doc.setFont(FONT, fett ? "bold" : "normal");
    doc.setFontSize(groesse);
    const hoehe = groesse * 0.47;
    for (const zeile of doc.splitTextToSize(inhalt, breite) as string[]) {
      platz(hoehe);
      doc.setFont(FONT, fett ? "bold" : "normal"); doc.setFontSize(groesse); farbe(hex);
      doc.text(zeile, x, y);
      y += hoehe;
    }
    y += abstand;
  }
  const abschnitt = (titel: string) => { y += 5; platz(20); schreibe(titel, { groesse: 14, fett: true, hex: "#111827", abstand: 3 }); };
  const anonym = bericht.modus === "anonym";
  const prozent = (wert: number | null) => wert === null ? "zu wenige Antworten" : `${wert} %`;
  const anzahl = (t: BerichtTeil) => `${anonym ? "mindestens " : ""}${t.anzahl} ${t.anzahl === 1 ? "Bewertung" : "Bewertungen"}`;

  if (logoPng) doc.addImage(logoPng, "PNG", M + CW - 52.6, 8, 52.6, 23.6);
  const kopf = { breite: logoPng ? CW - 60 : CW };
  schreibe(`${produktname} · Gemeinsamer Bericht`, { groesse: 7.5, hex: "#6b7280", abstand: 5, ...kopf });
  schreibe(bericht.organisation, { groesse: 20, fett: true, hex: "#111827", ...kopf });
  schreibe([bericht.kommune, heute(), anonym ? "Anonyme Organisation" : "Namentliche Organisation"].filter(Boolean).join(" · "), { hex: "#6b7280", ...kopf });
  y = Math.max(y, 36);
  flaeche("#00125A"); doc.rect(M, y, CW, 1.5, "F");
  y += 8;

  abschnitt("Durchschnittswerte");
  schreibe("Berechnet aus den Antworten, ohne KI. Übersprungene Fragen zählen nicht.", { hex: "#4b5563" });
  if (bericht.fehlend) schreibe(fehlendText(bericht.fehlend), { hex: "#4b5563" });
  for (const teil of [bericht.gesamt, ...bericht.einheiten]) {
    platz(16 + teil.werte.length * 7);
    y += 3;
    schreibe(`${teil.name} · ${anzahl(teil)}`, { groesse: 11, fett: true, hex: "#111827", abstand: 3 });
    for (const { label, wert } of teil.werte) {
      platz(7);
      doc.setFont(FONT, label === "Gesamt" ? "bold" : "normal"); doc.setFontSize(9.5); farbe("#1f2937");
      doc.text(label, M, y);
      doc.text(prozent(wert), M + CW, y, { align: "right" });
      if (wert !== null) {
        flaeche("#e4e8f2"); doc.rect(M + 88, y - 2.6, 60, 3, "F");
        if (wert > 0) { flaeche(scoreColor(wert)); doc.rect(M + 88, y - 2.6, 60 * wert / 100, 3, "F"); }
      }
      y += 6.5;
    }
  }

  if (text) {
    abschnitt("Zusammenfassung");
    schreibe(text.katalog.disclaimer, { groesse: 8.5, hex: "#4b5563" });
    for (const [titel, saetze] of [["Gemeinsamkeiten", text.gemeinsamkeiten], ["Unterschiede zwischen den Einheiten", text.unterschiede]] as const) {
      if (!saetze.length) continue;
      platz(14);
      schreibe(titel, { groesse: 11, fett: true });
      for (const satz of saetze) { platz(5); doc.setFont(FONT, "normal"); doc.setFontSize(9.5); farbe("#1f2937"); doc.text("•", M, y); schreibe(satz, { x: M + 4, breite: CW - 4 }); }
      y += 2;
    }
    abschnitt("Gemeinsamer Maßnahmenkatalog");
    if (mitHinweisen(text.katalog)) schreibe(HINWEIS_FUSSNOTE, { groesse: 8.5, hex: "#4b5563" });
    for (const gruppe of gruppiereKatalog(text.katalog)) {
      if (!gruppe.massnahmen.length) continue;
      platz(26);
      schreibe(gruppe.label, { groesse: 11, fett: true, hex: "#15498c" });
      for (const m of gruppe.massnahmen) {
        platz(18);
        schreibe(m.titel, { fett: true, abstand: 0.5 });
        schreibe(`${m.bereich} · Aufwand ${m.aufwand}`, { groesse: 8, hex: "#4b5563", abstand: 1 });
        schreibe(m.beschreibung, { abstand: 1 });
        if (m.verantwortung === "fremd") schreibe(`Entscheidung durch ${m.wer}. Eigener Beitrag: ${m.eigener_beitrag}`, { abstand: 1 });
        const hinweise = hinweisZeilen(m.hinweise);
        if (hinweise.length) schreibe(`${HINWEIS_TITEL}:`, { groesse: 8, fett: true, hex: "#4b5563", abstand: 1 });
        for (const { titel, text: hinweis, grundlagen } of hinweise) {
          schreibe(`${titel}: ${hinweis}`, { groesse: 8, abstand: 1 });
          for (const g of grundlagen) schreibe(g.url ? `${g.text} · ${g.url}` : g.text, { groesse: 8, hex: "#4b5563", abstand: 1 });
        }
        for (const { text: quelle, url } of quellenZeilen(m.quellen)) schreibe(url ? `Quelle: ${quelle} · ${url}` : quelle, { groesse: 8, hex: "#4b5563", abstand: 1 });
        y += 3;
      }
    }
  }

  abschnitt("Enthaltene Bewertungen");
  schreibe(bericht.versionen.map(v => `Fragebogen Version ${v.version}: ${anonym ? "mindestens " : ""}${v.anzahl}`).join(" · "), { fett: true });
  if (anonym) schreibe("In anonymen Organisationen werden die Bewertungen nicht einzeln aufgeführt. Jeder Wert beruht auf Gruppen von drei Mitgliedern.");
  for (const b of bericht.bewertungen) {
    schreibe(`${b.email} · ${b.einheit} · ${formatiereDatumZeit(b.geteiltAm)} · ${b.ebene} · Version ${b.version} · ${b.werte ? `Gesamt ${prozent(b.werte[0].wert)}` : `nicht vergleichbar mit Version ${FRAGEBOGEN_VERSION}, zählt nicht mit`}`, { groesse: 8.5, abstand: 1.5 });
  }

  const seiten = doc.getNumberOfPages();
  for (let i = 1; i <= seiten; i++) {
    doc.setPage(i);
    doc.setFont(FONT, "normal"); doc.setFontSize(8); farbe("#6b7280");
    doc.text(`Seite ${i} von ${seiten}`, M + CW, 290, { align: "right" });
  }
  const name = bericht.organisation.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "Organisation";
  doc.save(`Gemeinsamer-Bericht-${name}.pdf`);
}
