import { bewerteteBereiche, TEILE, type ScoreResult } from "@/lib/reifegrad-model";

type Punkt = [number, number];

export const SKALA = "Mitte 0 % · außen 100 %";

/** Shared coordinates for SVG and PDF. Never connect across an unassessed topic. */
export function radarDaten(score: ScoreResult) {
  function punkt(i: number, radius: number): Punkt {
    const winkel = i * 2 * Math.PI / TEILE.length;
    return radius === 0 ? [0, 0] : [Math.sin(winkel) * radius, -Math.cos(winkel) * radius];
  }

  const bereiche = bewerteteBereiche(score);
  const minimum = bereiche[0]?.prozent;
  const unterschied = minimum !== bereiche.at(-1)?.prozent;
  const achsen = TEILE.map(({ kategorie, teil, label }, i) => {
    const k = score.kategorieScores[kategorie];
    const wert = k.beantwortet ? k.prozent : null;
    return {
      teil, label, wert,
      tief: unterschied && wert === minimum,
      ende: punkt(i, 100),
      buchstabe: punkt(i, 121),
      punkt: wert === null ? null : punkt(i, wert),
    };
  });
  const netz = [25, 50, 75, 100].map(radius => achsen.map((_, i) => punkt(i, radius)));
  const punkte = achsen.flatMap(a => a.punkt ? [a.punkt] : []);
  return { achsen, netz, flaeche: punkte.length === achsen.length ? punkte : null };
}
