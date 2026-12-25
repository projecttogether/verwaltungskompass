import { beitragsErgebnis, MIN_BEITRAEGE, type Beitrag } from "./organisation";
import { FRAGEN, TEILE, type Kategorie } from "./reifegrad-model";

// The only place that turns anonymous contributions into numbers.
//
// Every number is a mean over whole groups. A group belongs to one topic and stays as it
// is once published. Each new group brings at least three contributions that no earlier
// group of that topic contained. In any sum or difference of published results, the
// newest group involved therefore leaves at least three contributions with equal weight,
// so no calculation can isolate one, whatever joins, leaves or is regrouped in between.

/** One contribution's place in the published groups of a topic. */
export interface Zuordnung {
  bewertungId: string;
  kategorie: Kategorie;
  /** Null once the contribution was shared again: its answers may have changed. */
  gruppe: string | null;
  /** Size of the group. It counts only while all of its contributions are still shared. */
  anzahl: number;
}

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
    const zuordnung = new Map(bisher.filter(z => z.kategorie === kategorie).map(z => [z.bewertungId, z]));
    const stark = new Map<string, number>();
    for (const { bewertungId } of alle) {
      const gruppe = zuordnung.get(bewertungId)?.gruppe;
      if (gruppe) stark.set(gruppe, (stark.get(gruppe) ?? 0) + 1);
    }
    const gilt = (z?: Zuordnung) => !!z?.gruppe && stark.get(z.gruppe) === z.anzahl;
    const gezaehlt = alle.filter(b => gilt(zuordnung.get(b.bewertungId)));
    const wartend = alle.filter(b => !gezaehlt.includes(b));
    const frisch = wartend.filter(b => !zuordnung.has(b.bewertungId));
    // Contributions from a dissolved group come along with the next complete one.
    let zurueck = wartend.filter(b => zuordnung.has(b.bewertungId));
    while (frisch.length >= MIN_BEITRAEGE) {
      const mitglieder = [...zurueck, ...frisch.splice(0, MIN_BEITRAEGE)];
      zurueck = [];
      const gruppe = neueGruppe();
      neu.push(...mitglieder.map(({ bewertungId }) => ({ bewertungId, kategorie, gruppe, anzahl: mitglieder.length })));
      gezaehlt.push(...mitglieder);
    }
    const wert = gezaehlt.length ? gezaehlt.reduce((summe, b) => summe + b.prozent, 0) / gezaehlt.length : null;
    return { label, fragen: fragen.length, wert };
  });
  if (themen.every(t => t.wert === null)) return { werte: null, neu };
  // The total follows from the shown topics. A mean of the members' own totals would mix
  // topics of different groups and could give away who skipped or answered one.
  const gesamt = themen.every(t => t.wert !== null)
    ? themen.reduce((summe, t) => summe + t.wert! * t.fragen, 0) / FRAGEN.length
    : null;
  const gerundet = (wert: number | null) => wert === null ? null : Math.round(wert);
  return { werte: [{ label: "Gesamt", wert: gerundet(gesamt) }, ...themen.map(({ label, wert }) => ({ label, wert: gerundet(wert) }))], neu };
}
