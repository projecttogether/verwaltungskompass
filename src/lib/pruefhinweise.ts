import { z } from "zod";
import { oeffentlicheUrl, pruefdatum } from "./katalog-quellen";

// Check notes: whom to ask before a measure starts. The model only picks IDs; the texts come
// from the operator's file. A state line is dropped after its date, the general text stays.

const BUNDESLAENDER = [
  "Baden-Württemberg", "Bayern", "Berlin", "Brandenburg", "Bremen", "Hamburg", "Hessen", "Mecklenburg-Vorpommern",
  "Niedersachsen", "Nordrhein-Westfalen", "Rheinland-Pfalz", "Saarland", "Sachsen", "Sachsen-Anhalt", "Schleswig-Holstein", "Thüringen",
] as const;

const zeile = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const grundlage = z.strictObject({ titel: zeile(200), url: oeffentlicheUrl.optional() });
const landeshinweis = z.strictObject({ text: zeile(400), grundlage, geprueft: pruefdatum, gueltigBis: z.iso.date() });
const hinweis = z.strictObject({
  id: z.string().regex(/^[a-z][a-z-]{0,39}$/),
  titel: zeile(60),
  text: zeile(600),
  grundlage,
  geprueft: pruefdatum,
});

/** The operator's list. `wann` tells the model when a note applies; it is never shown. */
export const hinweisListe = z.array(hinweis.extend({
  wann: zeile(400),
  laender: z.partialRecord(z.enum(BUNDESLAENDER), landeshinweis).default({}),
})).max(20).refine((liste) => new Set(liste.map((h) => h.id)).size === liste.length);
type HinweisVorlage = z.output<typeof hinweisListe>[number];

/** The notes stored with a measure, with the line for the user's state. */
export const massnahmenHinweise = z.array(hinweis.extend({ land: landeshinweis.optional() })).max(20);
export type Pruefhinweis = z.output<typeof massnahmenHinweise>[number];

export const HINWEIS_TITEL = "Vor dem Start klären";
export const HINWEIS_FUSSNOTE = `Die Hinweise unter „${HINWEIS_TITEL}“ dienen der Vorbereitung und sind keine Rechtsberatung. Regeln Ihrer Kommune können strenger sein. Fehlt ein Hinweis, kann trotzdem etwas zu klären sein.`;

const heute = () => new Date().toISOString().slice(0, 10);

/** What the model sees: when each note applies, not its text. */
export function hinweisAuswahl(liste: HinweisVorlage[]) {
  return liste.map(({ id, titel, wann }) => ({ id, titel, wann }));
}

/** Only known IDs count, each once and in the operator's order. */
export function waehleHinweise(auswahl: unknown, liste: HinweisVorlage[], bundesland?: string): Pruefhinweis[] {
  if (!Array.isArray(auswahl)) return [];
  return liste.filter((h) => auswahl.includes(h.id)).map(({ id, titel, text, grundlage, geprueft, laender }) => {
    const land = Object.entries(laender).find(([name]) => name === bundesland)?.[1];
    return { id, titel, text, grundlage, geprueft, ...(land && { land }) };
  });
}

/** Display text and official links. Checked at display time, so saved catalogues age too. */
export function hinweisZeilen(hinweise?: Pruefhinweis[], tag = heute()) {
  return (hinweise ?? []).map(({ titel, text, grundlage, geprueft, land }) => {
    const teile = [{ text, grundlage, geprueft }, ...(land && land.gueltigBis >= tag ? [land] : [])];
    return {
      titel,
      text: teile.map((t) => t.text).join(" "),
      grundlagen: teile.map((t) => ({
        text: `Grundlage: ${t.grundlage.titel} (Quelle geprüft am ${t.geprueft.split("-").reverse().join(".")})`,
        url: t.grundlage.url && new URL(t.grundlage.url).href,
      })),
    };
  });
}

/** State lines past their date, for the start log. */
export function abgelaufeneHinweise(liste: HinweisVorlage[], tag = heute()): string[] {
  return liste.flatMap((h) => Object.entries(h.laender).filter(([, l]) => l.gueltigBis < tag).map(([land]) => `${h.titel} (${land})`));
}
