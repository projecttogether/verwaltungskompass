import { z } from "zod";
import type { BewertungKontext } from "./bewertung";
import type { Massnahme } from "./massnahmenkatalog";

export const STATUS = {
  geplant: "Geplant",
  in_umsetzung: "In Umsetzung",
  erledigt: "Erledigt",
  verworfen: "Verworfen",
} as const;
export type Status = keyof typeof STATUS;
export const MAX_NOTIZ = 400;
export const MAX_AUSWAHL = 24;

// Keep the selected text even when the next catalogue drops or rewrites the suggestion.
// A position, a title alone or a model's bisher_nr is not a reliable identity.
const massnahme = z.strictObject({
  kommune: z.string().min(1).max(300),
  fachbereich: z.string().max(300),
  ebene: z.string().max(50),
  titel: z.string().min(1).max(200),
  bereich: z.string().min(1).max(100),
  beschreibung: z.string().min(1).max(2000),
});
type Auswahl = z.infer<typeof massnahme>;

export function auswahl({ titel, bereich, beschreibung }: Massnahme, kontext: BewertungKontext): Auswahl {
  return { titel, bereich, beschreibung, kommune: kontext.orgName.trim(), fachbereich: kontext.positionFachbereich.trim(), ebene: kontext.ebene };
}

export function passtZumKontext(m: Auswahl, kontext: BewertungKontext) {
  return m.kommune === kontext.orgName.trim() && m.fachbereich === kontext.positionFachbereich.trim() && m.ebene === kontext.ebene;
}

export function gleicheMassnahme(a: Auswahl, b: Auswahl) {
  return a.kommune === b.kommune && a.ebene === b.ebene && a.fachbereich === b.fachbereich
    && a.titel === b.titel && a.bereich === b.bereich && a.beschreibung === b.beschreibung;
}

const felder = {
  status: z.enum(Object.keys(STATUS) as [Status, ...Status[]]),
  notiz: z.string().max(MAX_NOTIZ).refine((text) => !text.includes("\0") && text.isWellFormed()).trim(),
};
export const aenderungSchema = z.union([
  z.strictObject({ massnahme, ...felder }),
  z.strictObject({ fassung: z.uuid(), ...felder }),
  z.strictObject({ fassung: z.uuid(), entfernen: z.literal(true) }),
]);
export type Aenderung = z.infer<typeof aenderungSchema>;

export interface Fortschritt {
  massnahme: Auswahl;
  status: Status;
  notiz: string;
  /** A fresh token on every write prevents a stale form overwriting a later edit. */
  fassung: string;
  aktualisiertAm: string;
}
