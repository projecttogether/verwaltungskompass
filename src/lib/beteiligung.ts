import { MIN_BEITRAEGE, type Modus } from "./organisation";

export type Teilnahme = { einheit: string | null; begonnen: number; abgeschlossen: number };
/** In an anonymous organisation `begonnen` and `abgeschlossen` are lower bounds, never the counts. */
export type Beteiligung = Teilnahme & { eingeladen: number | null; quote: number | null };

/**
 * Participation per unit. Anonymous organisations get full steps of three only, so a single
 * member's start or contribution rarely shows and is never named. The total adds up the shown
 * steps: rounding the exact sum instead would reveal what the units hide.
 */
export function berechneBeteiligung(modus: Modus, einheiten: { id: string; personen: number }[], teilnahmen: Teilnahme[]) {
  const stufe = (n: number) => modus === "anonym" ? Math.floor(n / MIN_BEITRAEGE) * MIN_BEITRAEGE : n;
  const quote = (abgeschlossen: number, eingeladen: number | null) => eingeladen ? Math.min(100, Math.round(abgeschlossen / eingeladen * 100)) : null;
  const zeile = (einheit: string | null, eingeladen: number | null): Beteiligung => {
    const t = teilnahmen.find(t => t.einheit === einheit);
    const abgeschlossen = stufe(t?.abgeschlossen ?? 0);
    return { einheit, eingeladen, begonnen: stufe(t?.begonnen ?? 0), abgeschlossen, quote: quote(abgeschlossen, eingeladen) };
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
  return { gesamt, einheiten: teilnahmen.some(t => t.einheit === null) || !zeilen.length ? [...zeilen, ohne] : zeilen };
}
