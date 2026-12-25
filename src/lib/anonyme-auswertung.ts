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

export interface AnonymeWerte {
  /** Null without any complete group. */
  gesamt: Wert[] | null;
  /** `einheit` is null for members without a unit. Units without a complete group are missing. */
  einheiten: { einheit: string | null; werte: Wert[] }[];
}

type Punkt = { bewertungId: string; prozent: number };

function mittelwerte(proThema: Punkt[][]): Wert[] | null {
  if (proThema.every(p => !p.length)) return null;
  const themen = proThema.map(p => p.length ? Math.round(p.reduce((summe, b) => summe + b.prozent, 0) / p.length) : null);
  // The total follows from the shown, rounded topics, so it says nothing beyond them. A mean of
  // the members' own totals could give away topics that are withheld.
  const gesamt = themen.every(wert => wert !== null)
    ? Math.round(themen.reduce((summe, wert, i) => summe + wert * TEILE[i].fragen.length, 0) / FRAGEN.length)
    : null;
  return [{ label: "Gesamt", wert: gesamt }, ...TEILE.map(({ label }, i) => ({ label, wert: themen[i] }))];
}

/**
 * Forms new groups where enough contributions of a unit are waiting and computes the means.
 * The organisation's mean covers exactly the groups of its units, so subtracting units from it
 * leads to whole groups again. Expects the oldest contribution first and at most one per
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
  const einheiten = [...new Set(ergebnisse.map(e => e.einheit))];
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
  return {
    gesamt: mittelwerte(gezaehlt.map(proEinheit => proEinheit.flat())),
    einheiten: einheiten.flatMap((einheit, i) => {
      const werte = mittelwerte(gezaehlt.map(proEinheit => proEinheit[i]));
      return werte ? [{ einheit, werte }] : [];
    }),
    neu,
  };
}
