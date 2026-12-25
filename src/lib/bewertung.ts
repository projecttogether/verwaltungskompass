import { materialSchema, type Material } from "./umsetzung";
import { z } from "zod";
import { berechneScore, leseReifegrad, EBENEN, FRAGEN, FRAGEBOGEN_VERSION, KATEGORIEN, type Ebene, type Kategorie, type ScoreResult } from "./reifegrad-model";
import { leseKatalog, type Katalog } from "./massnahmenkatalog";
import { KI_ANBIETER, type KiAnbieter } from "./ki-auswahl";
import type { Nachricht } from "./beratung";

// A saved assessment: the state needed to resume /check. Scores are never stored;
// they are recomputed from the answers with the current questionnaire.

export const BEWERTUNG_PHASEN = ["kontext", "assessment", "ergebnis", "chat"] as const;
export type BewertungPhase = (typeof BEWERTUNG_PHASEN)[number];

export interface BewertungKontext {
  orgName: string;
  funktion: string;
  positionFachbereich: string;
  ebene: Ebene;
  /** Details an organisation prepared for its members, copied when the assessment started. */
  vorgaben?: string;
}

/** Fits the prepared details of an organisation (organisation.ts). */
export const MAX_VORGABEN_ZEICHEN = 4000;

export interface BewertungStand {
  version: 1;
  /** Missing on legacy assessments. Null means "Ohne KI". */
  kiAnbieter?: KiAnbieter | null;
  fragebogenVersion: number;
  phase: BewertungPhase;
  aktuelleFrage: number;
  /** Explicit skips distinguish unanswered questions from those still ahead. */
  uebersprungen?: string[];
  kontext: BewertungKontext;
  antworten: Record<string, number>;
  nachrichten: Nachricht[];
  katalog: Katalog | null;
  material?: Material[];
}

export const MAX_NACHRICHTEN = 500;
const MAX_NACHRICHT_ZEICHEN = 20_000;
const MAX_KONTEXT_ZEICHEN = 300;

const kontextText = z.string().trim().max(MAX_KONTEXT_ZEICHEN);
const nachrichtSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_NACHRICHT_ZEICHEN),
  rueckfrage: z.object({ frage: z.string().max(MAX_NACHRICHT_ZEICHEN), optionen: z.array(z.string().max(MAX_NACHRICHT_ZEICHEN)).max(5) }).optional(),
  error: z.boolean().optional(),
  unvollstaendig: z.boolean().optional(),
});
const standSchema = z.object({
  version: z.literal(1),
  kiAnbieter: z.enum(KI_ANBIETER).nullable().optional(),
  fragebogenVersion: z.number().int().positive(),
  phase: z.enum(BEWERTUNG_PHASEN),
  aktuelleFrage: z.number().int().min(0).max(FRAGEN.length - 1),
  uebersprungen: z.array(z.enum(FRAGEN.map(f => f.id))).max(FRAGEN.length).optional(),
  kontext: z.object({
    orgName: kontextText.min(1),
    funktion: kontextText,
    positionFachbereich: kontextText,
    ebene: z.enum(Object.keys(EBENEN) as [Ebene, ...Ebene[]]),
    vorgaben: z.string().trim().max(MAX_VORGABEN_ZEICHEN).optional(),
  }),
  antworten: z.record(z.string(), z.unknown()),
  nachrichten: z.array(nachrichtSchema).max(MAX_NACHRICHTEN),
  katalog: z.unknown().nullable(),
  material: z.array(materialSchema).optional(),
});

/** Validates untrusted input (browser storage, request bodies, stored rows). Throws on invalid input. */
export function leseBewertungStand(input: unknown): BewertungStand {
  const parsed = standSchema.safeParse(input);
  if (!parsed.success) throw new Error("Ungültiger Bewertungsstand");
  const { kontext, antworten, nachrichten, katalog, ...rest } = parsed.data;
  const score = leseReifegrad(antworten, kontext.ebene);
  if (rest.uebersprungen) {
    rest.uebersprungen = [...new Set(rest.uebersprungen)].filter(id => antworten[id] === undefined);
  }
  return {
    ...rest,
    // Older tabs could reach the results after skipping every question.
    phase: rest.phase === "ergebnis" && !score.beantworteteFragen ? "assessment" : rest.phase,
    kontext,
    antworten: { ...(antworten as Record<string, number>) },
    // Client-side error notices are display state, not conversation.
    nachrichten: nachrichten.filter((n) => !n.error).map(({ role, content, rueckfrage, unvollstaendig }) => ({ role, content, ...(rueckfrage ? { rueckfrage } : {}), ...(unvollstaendig ? { unvollstaendig } : {}) })),
    katalog: katalog === null || katalog === undefined ? null : leseKatalog(katalog),
  };
}

/** Older assessments did not distinguish skips from questions still ahead. */
export function bisherUebersprungen(stand: BewertungStand): string[] {
  if (stand.uebersprungen) return stand.uebersprungen;
  const abgeschlossen = stand.phase === "ergebnis" || (stand.phase === "chat" && stand.aktuelleFrage === FRAGEN.length - 1);
  const bis = abgeschlossen ? FRAGEN.length : stand.aktuelleFrage;
  return FRAGEN.slice(0, bis).filter(f => stand.antworten[f.id] === undefined).map(f => f.id);
}

/** Read existing data without losing valid answers because an old catalogue was malformed. */
export function leseBestehendenBewertungStand(input: unknown): BewertungStand {
  try { return leseBewertungStand(input); }
  catch (error) {
    if (!input || typeof input !== "object" || Array.isArray(input) || !("katalog" in input) || input.katalog == null) throw error;
    // All other fields, including answers and conversation, still pass strict validation.
    return leseBewertungStand({ ...input, katalog: null });
  }
}

/** Key-order independent JSON, for comparing states that went through the database. */
export function kanonisch(wert: unknown): string {
  return JSON.stringify(wert, (_schluessel, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v);
}

/**
 * Canonical JSON of a state as the server stores it (trimmed context, no error notices),
 * so a local state and its saved copy compare equal. Invalid states keep their raw form;
 * the server rejects them anyway.
 */
export function gespeicherteForm(stand: BewertungStand): string {
  try {
    return kanonisch(leseBewertungStand(stand));
  } catch {
    return kanonisch(stand);
  }
}

export function neuerBewertungStand(kontext: BewertungKontext): BewertungStand {
  return { version: 1, fragebogenVersion: FRAGEBOGEN_VERSION, phase: "assessment", aktuelleFrage: 0, kontext, antworten: {}, nachrichten: [], katalog: null };
}

export function ergebnis(stand: Pick<BewertungStand, "antworten" | "kontext">): ScoreResult | null {
  const score = berechneScore(stand.antworten, stand.kontext.ebene);
  return score.beantworteteFragen ? score : null;
}

export interface BewertungUebersicht {
  kommune: string;
  ebene: Ebene;
  ebeneLabel: string;
  phase: BewertungPhase;
  fragebogenVersion: number;
  prozent: number | null;
  stufe: string | null;
  stufeLabel: string | null;
  beantworteteFragen: number;
  gesamtFragen: number;
  massnahmen: number;
  nachrichten: number;
}

export function aktuellesErgebnis(stand: BewertungStand) {
  return stand.fragebogenVersion === FRAGEBOGEN_VERSION ? ergebnis(stand) : null;
}

export function uebersicht(stand: BewertungStand): BewertungUebersicht {
  const score = aktuellesErgebnis(stand);
  return {
    kommune: stand.kontext.orgName,
    ebene: stand.kontext.ebene,
    ebeneLabel: EBENEN[stand.kontext.ebene].label,
    phase: stand.phase,
    fragebogenVersion: stand.fragebogenVersion,
    prozent: score?.prozent ?? null,
    stufe: score?.stufe ?? null,
    stufeLabel: score?.stufeLabel ?? null,
    beantworteteFragen: Object.keys(stand.antworten).length,
    gesamtFragen: FRAGEN.length,
    massnahmen: stand.katalog?.massnahmen.length ?? 0,
    nachrichten: stand.nachrichten.length,
  };
}

/**
 * Overview of a stored state read without its conversation and catalogue (`kopf`),
 * plus how many messages and measures those hold. Lists read only this much, because
 * a full state can reach 4 MiB. Null when the answers no longer fit the questionnaire.
 */
export function uebersichtAusKopf(kopf: unknown, anzahl: { nachrichten: number; massnahmen: number }): BewertungUebersicht | null {
  if (!kopf || typeof kopf !== "object" || Array.isArray(kopf)) return null;
  let stand: BewertungStand;
  try { stand = leseBewertungStand({ ...kopf, nachrichten: [], katalog: null }); } catch { return null; }
  return { ...uebersicht(stand), nachrichten: anzahl.nachrichten, massnahmen: anzahl.massnahmen };
}

export interface VergleichZeile {
  kategorie: Kategorie | "gesamt";
  label: string;
  a: number | null;
  b: number | null;
  differenz: number | null;
}

export interface Vergleich {
  zeilen: VergleichZeile[];
  hinweise: string[];
  zusammenfassung: string[];
  radar: { vorher: ScoreResult; aktuell: ScoreResult } | null;
}

/** Compares two assessments by percentage. A category without answers has no value. */
export function vergleiche(a: BewertungStand, b: BewertungStand): Vergleich {
  const ea = aktuellesErgebnis(a);
  const eb = aktuellesErgebnis(b);
  const hinweise: string[] = [];
  if (a.fragebogenVersion !== FRAGEBOGEN_VERSION || b.fragebogenVersion !== FRAGEBOGEN_VERSION) {
    hinweise.push("Die Fassungen des Fragebogens haben sich geändert. Für ältere Fassungen werden keine Werte berechnet.");
  }
  const gleicheEbene = a.kontext.ebene === b.kontext.ebene;
  if (!gleicheEbene) {
    hinweise.push(`Die Bewertungen betreffen unterschiedliche Ebenen (${EBENEN[a.kontext.ebene].label} und ${EBENEN[b.kontext.ebene].label}).`);
  }
  if (a.kontext.orgName !== b.kontext.orgName || a.kontext.positionFachbereich !== b.kontext.positionFachbereich) {
    hinweise.push("Kommune oder Fachbereich unterscheiden sich. Ein zeitlicher Vergleich ist nicht möglich.");
  }
  const vergleichbar = !hinweise.length;
  if (Object.keys(a.antworten).length !== FRAGEN.length || Object.keys(b.antworten).length !== FRAGEN.length) {
    hinweise.push("Nur beantwortete Fragen zählen. Veränderungen werden nur für Bereiche mit denselben beantworteten Fragen angezeigt.");
  }
  const zeile = (kategorie: VergleichZeile["kategorie"], label: string, pa: number | null, pb: number | null): VergleichZeile => {
    const gleicheFragen = FRAGEN.every(f => (kategorie !== "gesamt" && f.kategorie !== kategorie)
      || (a.antworten[f.id] === undefined) === (b.antworten[f.id] === undefined));
    const differenz = vergleichbar && gleicheFragen && pa !== null && pb !== null ? pb - pa : null;
    return { kategorie, label, a: pa, b: pb, differenz };
  };
  const themen = (Object.keys(KATEGORIEN) as Kategorie[]).map(k => {
    const ka = ea?.kategorieScores[k];
    const kb = eb?.kategorieScores[k];
    return zeile(k, KATEGORIEN[k].label, ka?.beantwortet ? ka.prozent : null, kb?.beantwortet ? kb.prozent : null);
  });
  const gesamt = zeile("gesamt", "Gesamt", ea?.prozent ?? null, eb?.prozent ?? null);
  const zusammenfassung: string[] = [];
  for (const [richtung, text] of [[1, "Verbessert"], [0, "Unverändert"], [-1, "Zurückgegangen"]] as const) {
    const labels = themen.filter(z => z.differenz !== null && Math.sign(z.differenz) === richtung).map(z => z.label);
    if (labels.length) zusammenfassung.push(`${text}: ${labels.join(", ")}.`);
  }
  if (zusammenfassung.length) {
    const fokus = themen.filter(z => z.b !== null && z.b < 100).sort((a, b) => a.b! - b.b!)[0];
    zusammenfassung.push(fokus ? `Nächster Fokus: ${fokus.label} (aktuell ${fokus.b} %). Prüfen Sie hier den nächsten Schritt.`
      : "Sichern Sie die erreichten Ergebnisse im Arbeitsalltag.");
  }
  const radar = ea && eb && gesamt.differenz !== null ? { vorher: ea, aktuell: eb } : null;
  return { zeilen: [gesamt, ...themen], hinweise, zusammenfassung, radar };
}
