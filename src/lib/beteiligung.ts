import { MIN_BEITRAEGE, type Modus } from "./organisation";

type Zahlen = { begonnen: number; abgeschlossen: number };
export type Teilnahme = Zahlen & { einheit: string | null };
/** In an anonymous organisation `begonnen` and `abgeschlossen` are lower bounds, never the counts. */
export type Beteiligung = Teilnahme & { eingeladen: number | null; quote: number | null };

/** What an anonymous organisation may show: full steps of three, and never less than before. */
export function erreichteStufen(bisher: Zahlen, jetzt: Zahlen): Zahlen {
  // A step that disappears when a known member moves or leaves would tell that they took part.
  const stufe = (alt: number, neu: number) => Math.max(alt, Math.floor(neu / MIN_BEITRAEGE) * MIN_BEITRAEGE);
  return { begonnen: stufe(bisher.begonnen, jetzt.begonnen), abgeschlossen: stufe(bisher.abgeschlossen, jetzt.abgeschlossen) };
}

/**
 * Participation per unit. Expects counts in named mode and `erreichteStufen` in anonymous mode.
 * The total adds up what the units show: rounding the exact sum instead would reveal what
 * they hide. Anonymous units below the first step get no row and are only listed as `verdeckt`.
 * Members without a unit follow the same steps, but below the first nothing mentions them.
 */
export function berechneBeteiligung(modus: Modus, einheiten: { id: string; personen: number }[], teilnahmen: Teilnahme[]) {
  const quote = (abgeschlossen: number, eingeladen: number | null) => eingeladen ? Math.min(100, Math.round(abgeschlossen / eingeladen * 100)) : null;
  const zeile = (einheit: string | null, eingeladen: number | null): Beteiligung => {
    const { begonnen, abgeschlossen } = teilnahmen.find(t => t.einheit === einheit) ?? { begonnen: 0, abgeschlossen: 0 };
    return { einheit, eingeladen, begonnen, abgeschlossen, quote: quote(abgeschlossen, eingeladen) };
  };
  const zeilen = einheiten.map(e => zeile(e.id, e.personen));
  const ohne = zeile(null, null);
  const summe = (feld: "begonnen" | "abgeschlossen" | "eingeladen", von: Beteiligung[]) => von.reduce((s, z) => s + (z[feld] ?? 0), 0);
  const eingeladen = zeilen.length ? summe("eingeladen", zeilen) : null;
  // Members without a unit have no number of invited people, so they do not enter the rate.
  const gesamt: Beteiligung = {
    einheit: null, eingeladen, begonnen: summe("begonnen", [...zeilen, ohne]), abgeschlossen: summe("abgeschlossen", [...zeilen, ohne]),
    quote: quote(summe("abgeschlossen", zeilen), eingeladen),
  };
  if (modus === "anonym") {
    const offen = (z: Beteiligung) => z.begonnen >= MIN_BEITRAEGE;
    return { gesamt, einheiten: [...zeilen, ohne].filter(offen), verdeckt: zeilen.filter(z => !offen(z)).map(z => z.einheit!) };
  }
  // An empty row would tell that members without a unit exist, for example from a unit removed in anonymous mode.
  return { gesamt, einheiten: ohne.begonnen || !zeilen.length ? [...zeilen, ohne] : zeilen, verdeckt: [] };
}
