import { z } from "zod";
import type { BewertungStand } from "./bewertung";
import { berechneScore, FRAGEBOGEN_VERSION, TEILE, type ScoreResult } from "./reifegrad-model";

export const MODI = {
  anonym: "Anonym",
  namentlich: "Namentlich",
};
export type Modus = keyof typeof MODI;
export const MIN_BEITRAEGE = 3;
export const SICHTBARKEIT = {
  anonym: "Die Organisationsleitung sieht nur Durchschnittswerte aus mindestens drei verschiedenen Mitgliedern. Einzelne Bewertungen und Namen bleiben verborgen.",
  namentlich: "Die Organisationsleitung sieht bei Freigabe Ihre E-Mail-Adresse, Antworten, Ergebnisse und den Katalog. Dieser kann Inhalte aus Dokumenten enthalten. Chat, Notizen und Anhänge bleiben privat.",
};

const id = z.uuid();
const modus = z.enum(["anonym", "namentlich"]);
export const orgAktion = z.discriminatedUnion("aktion", [
  z.strictObject({ aktion: z.literal("erstellen"), name: z.string().trim().min(1).max(100).regex(/^[^\p{Cc}<>]+$/u), modus }),
  z.strictObject({ aktion: z.literal("einladen"), id, email: z.email().max(254).toLowerCase() }),
  z.strictObject({ aktion: z.literal("beitreten"), einladung: id }),
  z.strictObject({ aktion: z.literal("freigeben"), id, bewertung: id, revision: z.number().int().positive().max(2147483647), modus }),
  z.strictObject({ aktion: z.literal("zurueckziehen"), id, bewertung: id }),
  z.strictObject({ aktion: z.literal("austreten"), id }),
  z.strictObject({ aktion: z.literal("aufloesen"), id }),
]);
export type OrgAktion = z.infer<typeof orgAktion>;

export type Beitrag = Pick<BewertungStand, "fragebogenVersion" | "antworten"> & { ebene: BewertungStand["kontext"]["ebene"] };
export type Organisation = { id: string; name: string; modus: Modus; admin: boolean };

export function beitragsErgebnis(b: Beitrag) {
  return b.fragebogenVersion === FRAGEBOGEN_VERSION ? berechneScore(b.antworten, b.ebene) : null;
}

// At most one active contribution per member in anonymous organisations.
// Apply the minimum separately to every topic, since people can skip questions.
// Expects the oldest contribution first: contributions count in threes, so
// that a mean never changes by a single new one.
export function mittelwerte(beitraege: Beitrag[]) {
  const scores = beitraege.map(beitragsErgebnis).filter((s): s is ScoreResult => !!s?.beantworteteFragen);
  if (scores.length < MIN_BEITRAEGE) return null;
  const mittel = (alle: number[]) => {
    const werte = alle.slice(0, alle.length - alle.length % MIN_BEITRAEGE);
    return werte.length ? Math.round(werte.reduce((a, b) => a + b, 0) / werte.length) : null;
  };
  return [
    { label: "Gesamt", wert: mittel(scores.map(s => s.prozent)) },
    ...TEILE.map(({ label, kategorie }) => ({
      label, wert: mittel(scores.flatMap(s => {
        const k = s.kategorieScores[kategorie];
        return k.beantwortet ? [k.prozent] : [];
      })),
    })),
  ];
}
