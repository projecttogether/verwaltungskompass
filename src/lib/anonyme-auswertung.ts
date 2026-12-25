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

/**
 * Forms new groups where enough contributions are waiting and computes the means.
 * Expects the oldest contribution first and at most one per member. `neu` must be stored
 * before the values are shown.
 */
export function werteAnonymAus(
  beitraege: { bewertungId: string; stand: Beitrag }[],
  bisher: Zuordnung[],
  neueGruppe: () => string,
): { werte: Wert[] | null; neu: Zuordnung[] } {
  const neu: Zuordnung[] = [];
  const ergebnisse = beitraege.flatMap(({ bewertungId, stand }) => {
    const score = beitragsErgebnis(stand);
    return score ? [{ bewertungId, score }] : [];
  });
  const themen = TEILE.map(({ kategorie, label, fragen }) => {
    const alle = ergebnisse.flatMap(({ bewertungId, score }) => {
      const k = score.kategorieScores[kategorie];
      return k.beantwortet ? [{ bewertungId, prozent: k.prozent }] : [];
    });
    const zuordnung = new Map(bisher.filter(z => z.kategorie === kategorie).map(z => [z.bewertungId, z.gruppe]));
    const gruppen = new Map<string, typeof alle>();
    for (const b of alle) {
      const gruppe = zuordnung.get(b.bewertungId);
      if (gruppe && gruppe !== ALTE_GRUPPE) gruppen.set(gruppe, [...gruppen.get(gruppe) ?? [], b]);
    }
    const gezaehlt = [...gruppen.values()].filter(g => g.length === MIN_BEITRAEGE).flat();
    const wartend = alle.filter(b => !zuordnung.has(b.bewertungId));
    while (wartend.length >= MIN_BEITRAEGE) {
      const gruppe = neueGruppe();
      const mitglieder = wartend.splice(0, MIN_BEITRAEGE);
      neu.push(...mitglieder.map(({ bewertungId }) => ({ bewertungId, kategorie, gruppe })));
      gezaehlt.push(...mitglieder);
    }
    const wert = gezaehlt.length ? Math.round(gezaehlt.reduce((summe, b) => summe + b.prozent, 0) / gezaehlt.length) : null;
    return { label, fragen: fragen.length, wert };
  });
  if (themen.every(t => t.wert === null)) return { werte: null, neu };
  // The total follows from the shown, rounded topics, so it says nothing beyond them. A mean of
  // the members' own totals could give away topics that are withheld.
  const gesamt = themen.every(t => t.wert !== null)
    ? Math.round(themen.reduce((summe, t) => summe + t.wert! * t.fragen, 0) / FRAGEN.length)
    : null;
  return { werte: [{ label: "Gesamt", wert: gesamt }, ...themen.map(({ label, wert }) => ({ label, wert }))], neu };
}
