import { z } from "zod";
import { inhalteOrdner, leseInhalt, rechtstexte } from "./inhalte";
import { FRAGEN, KATEGORIEN, STUFE_BESCHREIBUNG } from "./reifegrad-model";

// The home page sections below the start. Their texts come from the operator's
// startseite.json at request time; the code makes no claims of its own about the
// operator, privacy, hosting or certificates. A section without content stays hidden.

export const STARTSEITE_DATEI = "startseite.json";

/** Same rule as betreiber.json: content links are rendered as href, so only web and mail links. */
export function istErlaubterLink(url: string): boolean {
  return /^(https:\/\/|mailto:)\S+$/.test(url) && url.length <= 500;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const titel = text(120);
const link = z.strictObject({ text: text(120), url: z.string().refine(istErlaubterLink, "nur https:// oder mailto:") });

/**
 * A Markdown text, or one text for each AI state. A section whose required text has no
 * variant for the current state is hidden, so AI features are only advertised when AI is on.
 */
const variante = (max: number) => z.union([
  text(max),
  z.strictObject({ mitKi: text(max).optional(), ohneKi: text(max).optional() })
    .refine((v) => v.mitKi !== undefined || v.ohneKi !== undefined, "mitKi oder ohneKi angeben"),
]);

type Variante = z.output<ReturnType<typeof variante>>;

/** Icons the operator can pick for a trust card. */
export const SYMBOLE = ["schloss", "schild", "server", "gebaeude", "personen", "ort", "dokument", "haken", "quellcode", "europa"] as const;
export type SymbolName = (typeof SYMBOLE)[number];

/** Columns for trust cards, so rows stay balanced: five cards make rows of three and two, not four and one. */
export const kartenSpalten = (anzahl: number) => (anzahl <= 4 ? Math.max(anzahl, 1) : Math.min(Math.ceil(anzahl / 2), 4));

/** An image the operator ships in public/marke/ (or the mounted marke/ folder), for example /marke/team.jpg. */
const markenBild = z.string().regex(/^\/marke\/(?!.*\.\.)[\w./-]+\.(svg|png|webp|jpe?g)$/i).max(200);

const bild = z.strictObject({ src: markenBild, alt: text(200) });

const startseiteSchema = z.strictObject({
  /** The start at the top: a photo beside the heading, shown in the brand blue. */
  einstieg: z.strictObject({ bild }).optional(),
  /** How it works: shown with the step graphic. */
  ablauf: z.strictObject({ titel, text: variante(1500).optional() }).optional(),
  /** Knowledge base, how the tool was developed, its limits, or other background. */
  hintergrund: z.array(z.strictObject({
    titel,
    text: variante(3000),
    /** Up to two photos; a card with photos spans the full width. */
    bilder: z.array(bild).max(2).optional(),
  })).max(6).default([]),
  vertrauen: z.strictObject({
    kennzeichen: text(60).optional(),
    titel,
    karten: z.array(z.strictObject({ symbol: z.enum(SYMBOLE), titel: text(80), text: variante(400) })).max(8).default([]),
  }).optional(),
  datenschutz: z.strictObject({ titel, text: variante(3000) }).optional(),
  /** Testimonials and references; publish only with the approval of everyone named. */
  stimmen: z.strictObject({
    titel,
    zitate: z.array(z.strictObject({ zitat: text(600), name: text(120), funktion: text(160).optional() })).max(6).default([]),
    referenzen: z.array(z.strictObject({
      name: text(120),
      url: z.string().regex(/^https:\/\/\S+$/).max(500).optional(),
      /** An image the operator ships in public/marke/, for example /marke/referenzen/stadt.svg. */
      logo: markenBild.optional(),
    })).max(12).default([]),
  }).optional(),
  betreiber: z.strictObject({ titel, text: variante(3000), link: link.optional() }).optional(),
  kontakt: z.strictObject({ titel, text: variante(1500).optional(), links: z.array(link).max(4).default([]) }).optional(),
});

export type Startseite = z.output<typeof startseiteSchema>;
export type Link = z.output<typeof link>;
export interface Bild { src: string; alt: string }

export interface Ablaufschritt {
  symbol: "fragen" | "reifegrad" | "ki";
  titel: string;
  text: string;
}

/** Home page sections with the texts for the current AI state; absent or empty sections are hidden. */
export interface StartseitenAnsicht {
  einstieg?: { bild: Bild };
  ablauf?: { titel: string; text?: string; schritte: Ablaufschritt[] };
  hintergrund: { titel: string; text: string; bilder?: Bild[] }[];
  vertrauen?: { kennzeichen?: string; titel: string; karten: { symbol: SymbolName; titel: string; text: string }[] };
  /** `seite`: the privacy page has text, so the summary links to it. */
  datenschutz?: { titel: string; text: string; seite: boolean };
  stimmen?: NonNullable<Startseite["stimmen"]>;
  betreiber?: { titel: string; text: string; link?: Link };
  kontakt?: { titel: string; text?: string; links: Link[] };
}

const ZAHLWORT = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];
const zahlwort = (n: number) => ZAHLWORT[n] ?? String(n);

/** The step graphic, derived from the questionnaire. The AI step only appears when AI is configured. */
export function ablaufSchritte(ki: boolean): Ablaufschritt[] {
  const schritte: Ablaufschritt[] = [
    {
      symbol: "fragen",
      titel: `${FRAGEN.length} Reifegradfragen beantworten`,
      text: `Aus ${zahlwort(Object.keys(KATEGORIEN).length)} Bereichen, für die ganze Verwaltung, ein Amt oder ein Team.`,
    },
    {
      symbol: "reifegrad",
      titel: "Modernisierungs\u00adreifegrad erfahren",
      text: `Eine von ${zahlwort(Object.keys(STUFE_BESCHREIBUNG).length)} Stufen und das Ergebnis je Bereich, auch als PDF.`,
    },
  ];
  if (ki) schritte.push({ symbol: "ki", titel: "Modernisierungs\u00adempfehlungen erhalten", text: "Ein KI-Assistent stellt mit Ihnen passende Maßnahmen zusammen." });
  return schritte;
}

// Raw HTML is not rendered, so a text of only comments or tags would leave an empty section.
// A tag name ends at a space, "/" or ">", so autolinks like <https://…> or <a@b.org> stay.
const HTML = /<!--[\s\S]*?-->|<\/?[A-Za-z][A-Za-z0-9-]*(?:[\s/][^>]*)?>/g;
const sichtbar = (t: string | undefined) => (t?.replace(HTML, "").trim() ? t : undefined);
const waehle = (v: Variante | undefined, ki: boolean) => sichtbar(typeof v === "string" ? v : v?.[ki ? "mitKi" : "ohneKi"]);

/** Picks the texts for the AI state and drops sections that are left without content. */
export function startseiteFuer(inhalt: Startseite, { ki, datenschutzSeite }: { ki: boolean; datenschutzSeite: boolean }): StartseitenAnsicht {
  const ansicht: StartseitenAnsicht = { hintergrund: [] };
  if (inhalt.einstieg) ansicht.einstieg = inhalt.einstieg;
  if (inhalt.ablauf) ansicht.ablauf = { titel: inhalt.ablauf.titel, text: waehle(inhalt.ablauf.text, ki), schritte: ablaufSchritte(ki) };
  for (const { titel, text, bilder } of inhalt.hintergrund) {
    const gewaehlt = waehle(text, ki);
    if (gewaehlt) ansicht.hintergrund.push(bilder?.length ? { titel, text: gewaehlt, bilder } : { titel, text: gewaehlt });
  }
  if (inhalt.vertrauen) {
    const karten = inhalt.vertrauen.karten.flatMap(({ symbol, titel, text }) => {
      const gewaehlt = waehle(text, ki);
      return gewaehlt ? [{ symbol, titel, text: gewaehlt }] : [];
    });
    if (karten.length > 0) ansicht.vertrauen = { kennzeichen: inhalt.vertrauen.kennzeichen, titel: inhalt.vertrauen.titel, karten };
  }
  const datenschutz = waehle(inhalt.datenschutz?.text, ki);
  if (inhalt.datenschutz && datenschutz) ansicht.datenschutz = { titel: inhalt.datenschutz.titel, text: datenschutz, seite: datenschutzSeite };
  if (inhalt.stimmen && inhalt.stimmen.zitate.length + inhalt.stimmen.referenzen.length > 0) ansicht.stimmen = inhalt.stimmen;
  const betreiber = waehle(inhalt.betreiber?.text, ki);
  if (inhalt.betreiber && betreiber) ansicht.betreiber = { titel: inhalt.betreiber.titel, text: betreiber, link: inhalt.betreiber.link };
  if (inhalt.kontakt) {
    const kontakt = waehle(inhalt.kontakt.text, ki);
    if (kontakt || inhalt.kontakt.links.length > 0) ansicht.kontakt = { titel: inhalt.kontakt.titel, text: kontakt, links: inhalt.kontakt.links };
  }
  return ansicht;
}

type Pruefung = { inhalt: Startseite } | { fehler: string };

function pruefeStartseite(): Pruefung {
  const roh = leseInhalt(STARTSEITE_DATEI);
  if (!roh.trim()) return { fehler: "fehlt oder ist leer" };
  let json: unknown;
  try {
    json = JSON.parse(roh);
  } catch {
    return { fehler: "ist kein gültiges JSON" };
  }
  const ergebnis = startseiteSchema.safeParse(json);
  if (ergebnis.success) return { inhalt: ergebnis.data };
  const probleme = ergebnis.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(Datei)"}: ${i.message}`);
  return { fehler: `ist ungültig (${probleme.join("; ")})` };
}

/** Sections for the current AI state; none when the file is missing or invalid. */
export function leseStartseite(ki: boolean): StartseitenAnsicht {
  const pruefung = pruefeStartseite();
  if ("fehler" in pruefung) return { hintergrund: [] };
  return startseiteFuer(pruefung.inhalt, { ki, datenschutzSeite: rechtstexte().datenschutz });
}

/** Logs at server start when startseite.json is missing or invalid. `{}` shows no sections without a warning. */
export function meldeStartseite() {
  const pruefung = pruefeStartseite();
  if ("fehler" in pruefung) {
    console.warn(`Startseite: ${STARTSEITE_DATEI} in ${inhalteOrdner()} ${pruefung.fehler}. Die Abschnitte unter dem Start bleiben ausgeblendet.`);
  }
}
