import { z } from "zod";
import { EBENEN, KATEGORIEN, type Ebene } from "./reifegrad-model";
import type { Massnahme } from "./massnahmenkatalog";
import type { BewertungKontext } from "./bewertung";

const text = (max: number) => z.string().trim().min(1).max(max).refine(s => s.isWellFormed() && !/\p{Cc}|https?:\/\//u.test(s));
const zeile = text(360);
export const planSchema = z.strictObject({
  schritte: z.array(z.strictObject({ wann: text(80), wer: text(100), aufgabe: zeile })).min(2).max(6),
  personal: zeile, kosten: zeile, abhaengigkeiten: zeile, nutzen: zeile,
  sicherheit: z.enum(["niedrig", "mittel", "hoch"]), begruendung: zeile,
});

// Plain text only. A draft can have empty cells to fill out after download.
const entwurf = (max: number) => text(max).refine(s => !/@|www\.|(?:\d[ ()+./-]*){7}/i.test(s));
export const vorlageSchema = z.strictObject({
  titel: entwurf(95),
  anleitung: entwurf(240),
  spalten: z.array(entwurf(55)).min(2).max(5),
  zeilen: z.array(z.array(z.union([entwurf(180), z.literal("")])).min(2).max(5)).min(2).max(12),
}).refine(v => v.zeilen.every(z => z.length === v.spalten.length && z.some(Boolean)));

export const massnahmeSchema = z.object({
  titel: z.string().trim().min(1).max(500), beschreibung: z.string().trim().min(1).max(4000),
  bereich: z.enum(Object.values(KATEGORIEN).map(k => k.label)),
  aufwand: z.enum(["niedrig", "hoch"]),
  verantwortung: z.enum(["eigen", "fremd"]),
  wer: z.string().trim().min(1).max(500).optional(),
  eigener_beitrag: z.string().trim().min(1).max(2000).optional(),
}).refine(m => m.verantwortung === "eigen" || (m.wer && m.eigener_beitrag));

const kontextSchema = z.object({
  orgName: z.string().trim().min(1).max(300),
  funktion: z.string().trim().max(300),
  positionFachbereich: z.string().trim().max(300),
  ebene: z.enum(Object.keys(EBENEN) as Ebene[]),
});
export const teamSchema = z.number().int().min(1).max(999999);
export const materialSchema = z.object({
  massnahme: massnahmeSchema,
  kontext: kontextSchema,
  teamgroesse: teamSchema.optional(),
  plan: planSchema.optional(),
  vorlage: vorlageSchema.optional(),
}).refine(m => m.plan || m.vorlage);

export type Material = z.infer<typeof materialSchema>;
export type Vorlage = z.infer<typeof vorlageSchema>;
export type Plan = z.infer<typeof planSchema>;
export type MaterialArt = "plan" | "vorlage";

export function materialPasst(eintrag: Material, m: Massnahme, k: BewertungKontext) {
  const alt = eintrag.massnahme;
  const kontext = eintrag.kontext;
  return kontext.orgName === k.orgName.trim() && kontext.ebene === k.ebene && kontext.funktion === k.funktion.trim()
    && kontext.positionFachbereich === k.positionFachbereich.trim() && alt.titel === m.titel && alt.bereich === m.bereich
    && alt.beschreibung === m.beschreibung && alt.aufwand === m.aufwand && alt.verantwortung === m.verantwortung
    && (m.verantwortung === "eigen" || (alt.wer === m.wer && alt.eigener_beitrag === m.eigener_beitrag));
}

export function schaetzung(plan: Plan) {
  return [
    ["Personalaufwand", plan.personal], ["Kosten", plan.kosten], ["Abhängigkeiten", plan.abhaengigkeiten],
    ["Erwarteter Nutzen", plan.nutzen], [`Sicherheit der Schätzung · ${plan.sicherheit}`, plan.begruendung],
  ];
}
