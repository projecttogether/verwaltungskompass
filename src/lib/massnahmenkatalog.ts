import { z } from "zod";
import { KATEGORIEN } from "./reifegrad-model";
import { massnahmenQuellen, quellenZeilen, waehleQuellen, type KatalogQuelle } from "./katalog-quellen";
import { HINWEIS_FUSSNOTE, HINWEIS_TITEL, hinweisZeilen, massnahmenHinweise, type Pruefhinweis } from "./pruefhinweise";

type MassnahmeInhalt = {
  titel: string;
  beschreibung: string;
  bereich: string;
  aufwand: "niedrig" | "hoch";
  quellen?: KatalogQuelle[];
  /** Missing when the catalogue was created without check notes; empty when none applies. */
  hinweise?: Pruefhinweis[];
  fixiert?: true;
};
export type Massnahme = MassnahmeInhalt & (
  | { verantwortung: "eigen" }
  | { verantwortung: "fremd"; wer: string; eigener_beitrag: string }
);

// Figures and their sources come from the server. The model supplies only short implications.
const folge = z.string().trim().min(1).max(240).regex(/^[^\p{N}\r\n]+$/u);
const folgen = z.object({ personal: folge, leistungen: folge, digitalisierung: folge });
const ausblickSchema = z.object({ grundlage: z.string().trim().min(1).max(1000), folgen: folgen.nullable() });
type Ausblick = z.infer<typeof ausblickSchema>;

export interface Katalog {
  version: number;
  org_name: string;
  erstellt_am: string;
  disclaimer: string;
  ausblick?: Ausblick;
  massnahmen: Massnahme[];
  /** After editing answers, only the user's pins remain until we refresh the suggestions. */
  nurFixierte?: true;
}

const GRUPPEN = [
  { id: "eigen-niedrig", label: "Direkt umsetzbar · niedriger Aufwand", aufwand: "niedrig", verantwortung: "eigen" },
  { id: "eigen-hoch", label: "Direkt umsetzbar · höherer Aufwand", aufwand: "hoch", verantwortung: "eigen" },
  { id: "fremd-niedrig", label: "Braucht andere · niedrigschwellig anstoßen", aufwand: "niedrig", verantwortung: "fremd" },
  { id: "fremd-hoch", label: "Braucht andere · größere Initiative nötig", aufwand: "hoch", verantwortung: "fremd" },
] as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Ungültiger Maßnahmenkatalog");
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Unvollständige Maßnahme");
  return value.trim();
}

const BEREICHE = Object.values(KATEGORIEN).map((k) => k.label);
const erstesWort = (name: string) => name.toLocaleLowerCase("de").match(/[\p{L}:]+/u)?.[0] ?? "";

/**
 * The exact label, or a longer name of the same area that starts with the label's first word,
 * as advice prompts may use ("Strategie und Wirkungsziele"). Other names, such as
 * "Digitalisierung", are rejected rather than mapped to an area.
 */
function leseBereich(value: unknown): string {
  const bereich = text(value);
  if (BEREICHE.includes(bereich)) return bereich;
  const treffer = BEREICHE.filter((label) => erstesWort(label) === erstesWort(bereich));
  if (treffer.length === 1) return treffer[0];
  throw new Error("Unbekannter Maßnahmenbereich"); // The name comes from the reply and would end up in the log.
}

function leseMassnahmen(value: unknown, gespeichert: boolean): Massnahme[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error("Der Maßnahmenkatalog enthält keine Maßnahmen");
  return value.map((entry) => {
    const m = object(entry);
    const bereich = leseBereich(m.bereich);
    if (m.aufwand !== "niedrig" && m.aufwand !== "hoch") throw new Error("Ungültiger Aufwand");
    const inhalt: MassnahmeInhalt = { titel: text(m.titel), beschreibung: text(m.beschreibung), bereich, aufwand: m.aufwand };
    if (gespeichert && m.fixiert === true) inhalt.fixiert = true;
    if (m.quellen !== undefined) inhalt.quellen = massnahmenQuellen.parse(m.quellen);
    if (m.hinweise !== undefined) inhalt.hinweise = massnahmenHinweise.parse(m.hinweise);
    if (m.verantwortung === "fremd") {
      return { ...inhalt, verantwortung: "fremd", wer: text(m.wer), eigener_beitrag: text(m.eigener_beitrag) };
    }
    if (m.verantwortung !== "eigen") throw new Error("Ungültige Verantwortung");
    return { ...inhalt, verantwortung: "eigen" };
  });
}

export function leseKatalog(value: unknown, quelle: "gespeichert" | "ki" = "gespeichert"): Katalog {
  const k = object(value);
  if (typeof k.version !== "number" || !Number.isFinite(k.version)) throw new Error("Ungültige Katalogversion");
  const erstellt_am = text(k.erstellt_am);
  if (!Number.isFinite(Date.parse(erstellt_am))) throw new Error("Ungültiges Katalogdatum");
  return {
    version: k.version, org_name: text(k.org_name), erstellt_am, disclaimer: text(k.disclaimer),
    ...(k.ausblick === undefined ? {} : { ausblick: ausblickSchema.parse(k.ausblick) }),
    massnahmen: leseMassnahmen(k.massnahmen, quelle === "gespeichert"),
    ...(quelle === "gespeichert" && k.nurFixierte === true ? { nurFixierte: true } : {}),
  };
}

export function nurFixierte(katalog: Katalog | null): Katalog | null {
  if (!katalog) return null;
  const massnahmen = katalog.massnahmen.filter((m) => m.fixiert);
  if (!massnahmen.length) return null;
  const { version, org_name, erstellt_am, disclaimer } = katalog;
  return { version, org_name, erstellt_am, disclaimer, massnahmen, nurFixierte: true };
}

/** Match continuations by their restored title. Always keep the original card, including sources. */
export function mitFixierten(neu: Katalog, bisher: Katalog | null): Katalog {
  const behalten = bisher?.massnahmen.filter((m) => m.fixiert);
  if (!behalten?.length) return neu;
  const titel = new Set(behalten.map((m) => m.titel.toLocaleLowerCase("de")));
  return { ...neu, massnahmen: [...behalten, ...neu.massnahmen.filter((m) => !titel.has(m.titel.toLocaleLowerCase("de")))] };
}

/**
 * A refreshed measure that names the previous one it continues (bisher_nr, counted from 1)
 * keeps that measure's title, so users recognize it; models tend to reword titles on every
 * refresh. Each previous title is used once; an invalid number is ignored.
 */
function behalteTitel(massnahmen: unknown, bisherige: Massnahme[]): unknown {
  if (!Array.isArray(massnahmen) || bisherige.length === 0) return massnahmen;
  const vergeben = new Set<number>();
  return massnahmen.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    const nr = Number((entry as Record<string, unknown>).bisher_nr);
    if (!Number.isInteger(nr) || nr < 1 || nr > bisherige.length || vergeben.has(nr)) return entry;
    vergeben.add(nr);
    return { ...entry, titel: bisherige[nr - 1].titel };
  });
}

export interface KatalogOptionen {
  grundlage?: string | null;
  quellen?: KatalogQuelle[];
  /** Turns the IDs a measure names into check notes; without it, model output never becomes a note. */
  hinweise?: (auswahl: unknown) => Pruefhinweis[];
}

/** The catalogue from a model's reply; `bisherige` are the measures of the catalogue it refreshes. */
export function erstelleKatalog(antwort: string, orgName: string, bisherige: Massnahme[] = [], { grundlage, quellen = [], hinweise }: KatalogOptionen = {}): Katalog {
  const json = antwort.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("Kein JSON in Katalogantwort");
  const parsed = object(JSON.parse(json));
  if (!Array.isArray(parsed.massnahmen)) throw new Error("Ungültiger Maßnahmenkatalog");
  const massnahmen = parsed.massnahmen.map((eintrag) => {
    const m = object(eintrag);
    // A link in prose would bypass source matching, especially in the Markdown export.
    for (const wert of [m.titel, m.beschreibung, m.wer, m.eigener_beitrag]) {
      if (typeof wert === "string" && /https?:\/\/|\]\(|<a\s/i.test(wert)) throw new Error("Links nur in den Quellen erlaubt");
    }
    return { ...m, quellen: waehleQuellen(m.quellen, quellen), hinweise: hinweise?.(m.hinweise) };
  });
  return leseKatalog({
    version: Date.now(),
    org_name: orgName,
    erstellt_am: new Date().toISOString(),
    disclaimer: "KI-generierter Maßnahmenkatalog auf Basis Ihrer Angaben. Die Maßnahmen können im Gespräch mit der KI-Beratung weiter vertieft, verfeinert und ergänzt werden.",
    ausblick: {
      grundlage: grundlage ?? "Für diese Eingabe liegen keine amtlichen Gemeindedaten und keine lokale Vorausberechnung für 2040 vor.",
      // Invalid implications should not retry the whole catalogue or hide the evidence.
      folgen: grundlage ? folgen.safeParse(parsed.ausblick).data ?? null : null,
    },
    massnahmen: behalteTitel(massnahmen, bisherige),
  }, "ki");
}

export function ausblickFolgen({ folgen }: Ausblick) {
  return folgen ? [["Personal", folgen.personal], ["Leistungen", folgen.leistungen], ["Digitalisierung", folgen.digitalisierung]] : [];
}

export function ausblickZeilen(ausblick: Ausblick) {
  return [ausblick.grundlage, ...ausblickFolgen(ausblick).map(([thema, text]) => `${thema}: ${text}`)];
}

export function gruppiereKatalog(katalog: Katalog) {
  return GRUPPEN.map((gruppe) => ({
    ...gruppe,
    massnahmen: katalog.massnahmen.filter((m) => m.aufwand === gruppe.aufwand && m.verantwortung === gruppe.verantwortung),
  }));
}

/** Whether the catalogue was created with check notes, even if none applies to a measure. */
export const mitHinweisen = (katalog: Katalog) => katalog.massnahmen.some((m) => m.hinweise);

const maskiere = (text: string) => text.replace(/[\\[\]*_`&]/g, "\\$&");
const verweis = ({ text, url }: { text: string; url?: string }) =>
  url ? `[${maskiere(text)}](<${url.replaceAll("&", "&amp;")}>)` : maskiere(text);

export function exportiereKatalog(katalog: Katalog): string {
  const lines = [`# Maßnahmenkatalog: ${katalog.org_name}`, `Erstellt: ${new Date(katalog.erstellt_am).toLocaleDateString("de-DE")}`, "", `> ${katalog.disclaimer}`, ""];
  if (mitHinweisen(katalog)) lines.push(`> ${HINWEIS_FUSSNOTE}`, "");
  if (katalog.ausblick) lines.push("## Ausblick 2040", "", ausblickZeilen(katalog.ausblick).join("\n\n"), "");
  for (const gruppe of gruppiereKatalog(katalog)) {
    if (!gruppe.massnahmen.length) continue;
    lines.push(`## ${gruppe.label}`, "");
    for (const m of gruppe.massnahmen) {
      lines.push(`### ${m.titel}`, `**Bereich:** ${m.bereich}`, "", m.beschreibung);
      if (m.verantwortung === "fremd") lines.push(`**Entscheidet:** ${m.wer}`, `**Dein Beitrag:** ${m.eigener_beitrag}`);
      const hinweise = hinweisZeilen(m.hinweise);
      if (hinweise.length) lines.push("", `**${HINWEIS_TITEL}**`);
      for (const { titel, text, grundlagen } of hinweise) {
        lines.push(`- **${maskiere(titel)}:** ${maskiere(text)}`, ...grundlagen.map((g) => `  - ${verweis(g)}`));
      }
      const quellen = quellenZeilen(m.quellen);
      if (quellen.length) lines.push("", "**Quellen**");
      for (const quelle of quellen) lines.push(quelle.url ? `- ${verweis(quelle)}` : quelle.text);
      lines.push("");
    }
  }
  return lines.join("\n");
}

export const ZEITRAEUME = ["Erste 4 Wochen", "Bis Monat 3", "Bis Monat 12"] as const;

/** A target for the first milestone, not a deadline or a prediction of completion. */
export function zeitraum(m: Pick<Massnahme, "aufwand" | "verantwortung">) {
  return ZEITRAEUME[Number(m.aufwand === "hoch") + Number(m.verantwortung === "fremd")];
}

export function zeitplan(katalog: Katalog) {
  return ZEITRAEUME.map(zeit => ({ zeit, massnahmen: katalog.massnahmen.filter(m => zeitraum(m) === zeit) }))
    .filter(gruppe => gruppe.massnahmen.length);
}
