import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { kuratierteQuellen } from "./katalog-quellen";
import { abgelaufeneHinweise, hinweisListe } from "./pruefhinweise";

// The operator's content: advice texts, product name, footer, privacy policy and terms.
// It lives in one folder outside the code, so one image serves any operator. Read at request time.

export const PROMPT_DATEI = "system-prompt.md";
export const WISSEN_DATEI = "knowledge-base.md";
export const QUELLEN_DATEI = "katalog-quellen.json";
/** Check notes: whom to ask before a measure starts. Optional. */
export const HINWEISE_DATEI = "pruefhinweise.json";
export const BETREIBER_DATEI = "betreiber.json";
/** Privacy policy, rendered at /datenschutz. Optional. */
export const DATENSCHUTZ_DATEI = "datenschutz.md";
/** Terms of use, rendered at /nutzungsbedingungen. Optional. */
export const BEDINGUNGEN_DATEI = "nutzungsbedingungen.md";

const link = z.strictObject({
  text: z.string().trim().min(1).max(120),
  // Rendered as href, so only web and mail links are accepted.
  url: z.string().regex(/^(https:\/\/|mailto:)\S+$/).max(500),
});

const betreiberSchema = z.strictObject({
  /** Product name in titles, logo text, emails, and PDFs. */
  name: z.string().trim().min(1).max(60),
  /** Footer lines on the start page. */
  fusszeile: z.array(z.strictObject({ text: z.string().trim().min(1).max(300), link: link.optional() })).max(6).default([]),
  /** Footer links on the start page, before the links to the privacy policy and terms. */
  fusszeilenLinks: z.array(link).max(4).default([]),
});

export type Betreiber = z.output<typeof betreiberSchema>;

const STANDARD: Betreiber = { name: "VerwaltungsKompass", fusszeile: [], fusszeilenLinks: [] };

/** KOMPASS_INHALTE_DIR, or inhalte/ in the working directory. */
export function inhalteOrdner(): string {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.KOMPASS_INHALTE_DIR?.trim() || "inhalte");
}

/** An unreadable file counts as empty, so missing advice texts never break the assessment. */
export function leseInhalt(datei: string): string {
  try {
    return fs.readFileSync(path.join(/* turbopackIgnore: true */ inhalteOrdner(), datei), "utf-8");
  } catch {
    return "";
  }
}

function pruefeBetreiber(): Betreiber | null {
  try {
    const ergebnis = betreiberSchema.safeParse(JSON.parse(leseInhalt(BETREIBER_DATEI)));
    return ergebnis.success ? ergebnis.data : null;
  } catch {
    return null;
  }
}

/** Name and footer; neutral defaults when betreiber.json is missing or invalid. */
export function leseBetreiber(): Betreiber {
  return pruefeBetreiber() ?? STANDARD;
}

/** Optional. An invalid list supplies no sources and is reported at startup. */
export function leseKatalogQuellen() {
  try {
    return kuratierteQuellen.parse(JSON.parse(leseInhalt(QUELLEN_DATEI)));
  } catch {
    return null;
  }
}

/** Optional. An invalid list supplies no check notes and is reported at startup. */
export function lesePruefhinweise() {
  try {
    return hinweisListe.parse(JSON.parse(leseInhalt(HINWEISE_DATEI)));
  } catch {
    return null;
  }
}

export type RechtstextDatei = typeof DATENSCHUTZ_DATEI | typeof BEDINGUNGEN_DATEI;
const RECHTSTEXTE: RechtstextDatei[] = [DATENSCHUTZ_DATEI, BEDINGUNGEN_DATEI];

/** The text of an optional legal page, or null when the file is missing or blank. */
export function leseRechtstext(datei: RechtstextDatei): string | null {
  const text = leseInhalt(datei);
  return text.trim() ? text : null;
}

/** Which legal pages exist. Pages and links of missing texts are hidden. */
export function rechtstexte(): { datenschutz: boolean; nutzungsbedingungen: boolean } {
  return { datenschutz: leseRechtstext(DATENSCHUTZ_DATEI) !== null, nutzungsbedingungen: leseRechtstext(BEDINGUNGEN_DATEI) !== null };
}

/**
 * Version of the legal texts a member consents to at sign-in: for each existing text its
 * file name and the first 16 hex digits of the SHA-256 of the file, so any edit gives a new
 * version and `sha256sum` reproduces it. Null when neither text exists.
 */
export function einwilligungsFassung(): string | null {
  const teile = RECHTSTEXTE.flatMap((datei) => {
    const text = leseRechtstext(datei);
    return text === null ? [] : [`${datei}:${createHash("sha256").update(text, "utf-8").digest("hex").slice(0, 16)}`];
  });
  return teile.length > 0 ? teile.join(" ") : null;
}

/** Returns content files that are missing, empty, or invalid. */
export function fehlendeInhalte(): string[] {
  const fehlend = [PROMPT_DATEI, WISSEN_DATEI].filter((datei) => !leseInhalt(datei).trim());
  if (!pruefeBetreiber()) fehlend.push(`${BETREIBER_DATEI} (gültiges JSON mit "name")`);
  const vorhanden = (datei: string) => fs.existsSync(path.join(/* turbopackIgnore: true */ inhalteOrdner(), datei));
  if (vorhanden(QUELLEN_DATEI) && !leseKatalogQuellen()) fehlend.push(`${QUELLEN_DATEI} (gültige Quellenliste)`);
  if (vorhanden(HINWEISE_DATEI) && !lesePruefhinweise()) fehlend.push(`${HINWEISE_DATEI} (gültige Prüfhinweise)`);
  return fehlend;
}

/** Logs the content folder at server start, or which files are unusable. */
export function meldeInhalte() {
  const fehlend = fehlendeInhalte();
  if (fehlend.length === 0) console.info(`Inhalte: ${inhalteOrdner()} (${leseBetreiber().name}).`);
  else console.warn(`Inhalte unvollständig in ${inhalteOrdner()}: ${fehlend.join(", ")}`);
  const abgelaufen = abgelaufeneHinweise(lesePruefhinweise() ?? []);
  if (abgelaufen.length > 0) console.warn(`${HINWEISE_DATEI}: Landeshinweise abgelaufen und ausgeblendet, bitte prüfen: ${abgelaufen.join(", ")}`);
  // The legal pages are optional; without them their pages answer 404 and their links are hidden.
  const ohne = RECHTSTEXTE.filter((datei) => leseRechtstext(datei) === null);
  if (ohne.length > 0) console.info(`Ohne ${ohne.join(" und ")}: Seite und Links dazu sind ausgeblendet.`);
}
