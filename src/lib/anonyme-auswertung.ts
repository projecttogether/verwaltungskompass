import { beitragsErgebnis, MIN_BEITRAEGE, type Beitrag } from "./organisation";
import { FRAGEN, TEILE, type Kategorie } from "./reifegrad-model";

// The only place that turns anonymous contributions into numbers.
//
// Every number is a mean over whole groups of three. A contribution belongs to at most one
// group per topic, ever: when a member of a published group leaves, the group stops counting
// and its other contributions are not used again. Published groups therefore never overlap,
// and no sum, difference or bound of published results narrows down fewer than three people.

/** The published group that contains a contribution, per topic. Never changes. */
export interface Zuordnung {
  bewertungId: string;
  kategorie: Kategorie;
  gruppe: string;
}

/** Contributions from before fixed groups existed. They may be part of an earlier average. */
export const ALTE_GRUPPE = "alt";

export type Wert = { label: string; wert: number | null };

/** `einheit` is null for members without a unit. `anzahl` is the count shown for the unit: contributions in its fullest topic, always a multiple of three. */
export interface EinheitWerte { einheit: string | null; werte: Wert[]; anzahl: number }

export interface AnonymeWerte {
  /** Null without any complete group. */
  gesamt: Wert[] | null;
  /** Units without a complete group are missing. The order says nothing about when somebody contributed. */
  einheiten: EinheitWerte[];
}

type Punkt = { bewertungId: string; prozent: number };

const mittel = (punkte: Punkt[]) => punkte.length ? Math.round(punkte.reduce((summe, b) => summe + b.prozent, 0) / punkte.length) : null;

function mitGesamt(themen: (number | null)[]): Wert[] | null {
  if (themen.every(wert => wert === null)) return null;
  // The total follows from the shown, rounded topics, so it says nothing beyond them. A mean of
  // the members' own totals could give away topics that are withheld.
  const gesamt = themen.every(wert => wert !== null)
    ? Math.round(themen.reduce((summe, wert, i) => summe + wert * TEILE[i].fragen.length, 0) / FRAGEN.length)
    : null;
  return [{ label: "Gesamt", wert: gesamt }, ...TEILE.map(({ label }, i) => ({ label, wert: themen[i] }))];
}

/**
 * The mean over some or all units, computed only from what the units already show: their rounded
 * means and one count each. Weights per topic would tell where members skipped questions. Whichever
 * units an admin combines, comparing the results says nothing beyond the units themselves.
 */
export function fasseEinheitenZusammen(einheiten: EinheitWerte[]): Wert[] | null {
  return mitGesamt(TEILE.map((_, i) => {
    const mitWert = einheiten.flatMap(e => e.werte[i + 1].wert === null ? [] : [{ wert: e.werte[i + 1].wert!, anzahl: e.anzahl }]);
    const anzahl = mitWert.reduce((summe, e) => summe + e.anzahl, 0);
    return anzahl ? Math.round(mitWert.reduce((summe, e) => summe + e.wert * e.anzahl, 0) / anzahl) : null;
  }));
}

/**
 * Forms new groups where enough contributions of a unit are waiting and computes the means.
 * Expects the oldest contribution first and at most one per
 * member. `neu` must be stored before the values are shown.
 */
export function werteAnonymAus(
  beitraege: { bewertungId: string; einheit: string | null; stand: Beitrag }[],
  bisher: Zuordnung[],
  neueGruppe: () => string,
): AnonymeWerte & { neu: Zuordnung[] } {
  const neu: Zuordnung[] = [];
  const ergebnisse = beitraege.flatMap(({ stand, ...rest }) => {
    const score = beitragsErgebnis(stand);
    return score ? [{ ...rest, score }] : [];
  });
  const einheiten = [...new Set(ergebnisse.map(e => e.einheit))].sort((a, b) => (a ?? "") < (b ?? "") ? -1 : 1);
  // Per topic and unit: the contributions of all complete groups.
  const gezaehlt = TEILE.map(({ kategorie }) => {
    const zuordnung = new Map(bisher.filter(z => z.kategorie === kategorie).map(z => [z.bewertungId, z.gruppe]));
    return einheiten.map(einheit => {
      const alle = ergebnisse.flatMap(({ bewertungId, einheit: e, score }) => {
        const k = score.kategorieScores[kategorie];
        return e === einheit && k.beantwortet ? [{ bewertungId, prozent: k.prozent }] : [];
      });
      const gruppen = new Map<string, Punkt[]>();
      for (const b of alle) {
        const gruppe = zuordnung.get(b.bewertungId);
        if (gruppe && gruppe !== ALTE_GRUPPE) gruppen.set(gruppe, [...gruppen.get(gruppe) ?? [], b]);
      }
      const punkte = [...gruppen.values()].filter(g => g.length === MIN_BEITRAEGE).flat();
      const wartend = alle.filter(b => !zuordnung.has(b.bewertungId));
      while (wartend.length >= MIN_BEITRAEGE) {
        const gruppe = neueGruppe();
        const mitglieder = wartend.splice(0, MIN_BEITRAEGE);
        neu.push(...mitglieder.map(({ bewertungId }) => ({ bewertungId, kategorie, gruppe })));
        punkte.push(...mitglieder);
      }
      return punkte;
    });
  });
  const sichtbar = einheiten.flatMap((einheit, i) => {
    const proThema = gezaehlt.map(proEinheit => proEinheit[i]);
    const werte = mitGesamt(proThema.map(mittel));
    return werte ? [{ einheit, werte, anzahl: Math.max(...proThema.map(p => p.length)) }] : [];
  });
  return { gesamt: fasseEinheitenZusammen(sichtbar), einheiten: sichtbar, neu };
}
