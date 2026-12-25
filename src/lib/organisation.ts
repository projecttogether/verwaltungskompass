import { z } from "zod";
import type { BewertungStand } from "./bewertung";
import { berechneScore, FRAGEBOGEN_VERSION } from "./reifegrad-model";

export const MODI = {
  anonym: "Anonym",
  namentlich: "Namentlich",
};
export type Modus = keyof typeof MODI;
export const MIN_BEITRAEGE = 3;
export const SICHTBARKEIT = {
  anonym: "Die Organisationsleitung sieht nur Durchschnittswerte je Einheit und insgesamt, immer aus mindestens drei verschiedenen Mitgliedern. Einzelne Bewertungen und Namen bleiben verborgen, auch wer teilgenommen hat. Die Beteiligung je Einheit sieht sie nur in Dreierschritten. Die Durchschnittswerte kann sie für einen Bericht an eine KI geben. Wechselt sie später zu namentlich, werden alle anonymen Beiträge gelöscht und nicht offengelegt.",
  namentlich: "Die Organisationsleitung sieht bei Freigabe Ihre E-Mail-Adresse, Antworten, Ergebnisse und den Katalog. Dieser kann Inhalte aus Dokumenten enthalten. Chat, Notizen und Anhänge bleiben privat. Außerdem sieht sie, wie viele Mitglieder je Einheit begonnen und freigegeben haben. Für einen Bericht kann sie berechnete Werte ohne E-Mail-Adressen an eine KI geben.",
};

const id = z.uuid();
const modus = z.enum(["anonym", "namentlich"]);
const zeile = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}<>]*$/u);
const absatz = z.string().trim().max(1500);
const einheitFelder = { name: zeile(100).min(1), personen: z.coerce.number().int().min(1).max(100_000) };
const kontextFelder = { kommune: zeile(100), groesse: zeile(200), struktur: absatz, vorhaben: absatz };
export type OrgKontext = z.infer<z.ZodObject<typeof kontextFelder>>;

export const orgAktion = z.discriminatedUnion("aktion", [
  z.strictObject({ aktion: z.literal("erstellen"), name: z.string().trim().min(1).max(100).regex(/^[^\p{Cc}<>]+$/u), modus }),
  z.strictObject({ aktion: z.literal("einladen"), id, email: z.email().max(254).toLowerCase(), einheit: z.union([id, z.literal("")]).optional() }),
  z.strictObject({ aktion: z.literal("vorbereiten"), id, ...kontextFelder }),
  z.strictObject({ aktion: z.literal("einheitAnlegen"), id, ...einheitFelder }),
  z.strictObject({ aktion: z.literal("einheitAendern"), id, einheit: id, ...einheitFelder }),
  z.strictObject({ aktion: z.literal("einheitLoeschen"), id, einheit: id }),
  z.strictObject({ aktion: z.literal("linkErneuern"), id, einheit: id }),
  z.strictObject({ aktion: z.literal("linkSperren"), id, einheit: id }),
  z.strictObject({ aktion: z.literal("beitreten"), einladung: id, modus }),
  z.strictObject({ aktion: z.literal("namentlichWerden"), id }),
  z.strictObject({ aktion: z.literal("beginnen"), id, modus }),
  z.strictObject({ aktion: z.literal("erinnern"), id }),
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

export const OHNE_EINHEIT = "Ohne Einheit";

/** Every unit and the members without one (`id: null`) with a label of its own, although names may repeat. */
export function eindeutigeNamen(einheiten: { id: string; name: string; entfernt: boolean }[]): { id: string | null; name: string }[] {
  const vergeben = new Set([OHNE_EINHEIT]);
  const benannt = einheiten.map(({ id, name, entfernt }) => {
    const basis = entfernt ? `${name} (entfernt)` : name;
    let label = basis;
    for (let nr = 2; vergeben.has(label); nr++) label = `${basis} (${nr})`;
    vergeben.add(label);
    return { id, name: label };
  });
  return [...benannt, { id: null, name: OHNE_EINHEIT }];
}
export const LINK_TAGE = 90;
/** Days between two reminders for one organisation. */
export const ERINNERUNG_TAGE = 3;
export type Einheit = { id: string; name: string; personen: number; link: string | null; linkBis: Date | null };

/** The prepared context as one text for the assessment and the advice. Empty without details. */
export function vorgabenText(k: OrgKontext | null): string {
  if (!k) return "";
  return [["Größe", k.groesse], ["Struktur", k.struktur], ["Laufende Vorhaben", k.vorhaben]]
    .filter(([, text]) => text).map(([label, text]) => `${label}: ${text}`).join("\n");
}
