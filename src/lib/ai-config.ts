// AI is optional and configured only through the environment, so one image works with
// any provider or model, or with none. The code holds no model IDs.

import { KI_ANBIETER, type KiAnbieter, type KiOption } from "./ki-auswahl";

export interface KiEinstellungen {
  anbieter: KiAnbieter;
  apiKey: string;
  modell: string;
  /** Passed to the provider's own effort setting; omitted when not configured. */
  effort?: string;
}

type Env = Record<string, string | undefined>;
const wert = (env: Env, name: string) => env[name]?.trim() || "";

const SCHLUESSEL: Record<KiAnbieter, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", mistral: "MISTRAL_API_KEY" };
/** Company names shown in privacy notices. */
const ANBIETER_NAMEN: Record<KiAnbieter, string> = { anthropic: "Anthropic", openai: "OpenAI", mistral: "Mistral AI" };
const KI_VARIABLEN = ["AI_PROVIDER", "AI_MODEL", "AI_EFFORT", ...Object.values(SCHLUESSEL)];

/** AI_PROVIDER wins; without it the first provider whose key is set: Anthropic, OpenAI, Mistral. */
function anbieter(env: Env): KiAnbieter | "ungueltig" | null {
  const gewaehlt = wert(env, "AI_PROVIDER").toLowerCase();
  if (gewaehlt) return Object.hasOwn(SCHLUESSEL, gewaehlt) ? gewaehlt as KiAnbieter : "ungueltig";
  if (wert(env, SCHLUESSEL.anthropic)) return "anthropic";
  if (wert(env, SCHLUESSEL.openai)) return "openai";
  if (wert(env, SCHLUESSEL.mistral)) return "mistral";
  return null;
}

/** Returns missing or invalid settings. An empty list means AI is enabled. */
function fehlendeEinzelEinstellungen(env: Env): string[] {
  const fehlend: string[] = [];
  const gewaehlt = anbieter(env);
  if (gewaehlt === "ungueltig") fehlend.push("AI_PROVIDER (anthropic, openai oder mistral)");
  else if (gewaehlt === null) fehlend.push("ANTHROPIC_API_KEY, OPENAI_API_KEY oder MISTRAL_API_KEY");
  else if (!wert(env, SCHLUESSEL[gewaehlt])) fehlend.push(SCHLUESSEL[gewaehlt]);
  if (!wert(env, "AI_MODEL")) fehlend.push("AI_MODEL");
  return fehlend;
}

/** A scoped model opts into provider selection. A spare key alone never enables a provider. */
function konfiguration(env: Env): { aktiv: KiEinstellungen[]; fehler: string[]; auswahl: boolean } {
  const aktiv: KiEinstellungen[] = [];
  const fehler: string[] = [];
  const auswahl = KI_ANBIETER.some((id) => wert(env, `AI_MODEL_${id.toUpperCase()}`));
  if (!auswahl) {
    const id = anbieter(env);
    const fehler = fehlendeEinzelEinstellungen(env);
    if (id && id !== "ungueltig" && !fehler.length) {
      const effort = wert(env, "AI_EFFORT");
      aktiv.push({ anbieter: id, apiKey: wert(env, SCHLUESSEL[id]), modell: wert(env, "AI_MODEL"), ...(effort ? { effort } : {}) });
    }
    return { aktiv, fehler, auswahl };
  }

  for (const id of KI_ANBIETER) {
    const suffix = id.toUpperCase();
    const modell = wert(env, `AI_MODEL_${suffix}`);
    if (!modell) continue;
    const apiKey = wert(env, SCHLUESSEL[id]);
    if (!apiKey) {
      fehler.push(SCHLUESSEL[id]);
      continue;
    }
    const effort = wert(env, `AI_EFFORT_${suffix}`);
    aktiv.push({ anbieter: id, apiKey, modell, ...(effort ? { effort } : {}) });
  }
  const bevorzugt = wert(env, "AI_PROVIDER").toLowerCase();
  if (bevorzugt) {
    const index = aktiv.findIndex((ki) => ki.anbieter === bevorzugt);
    // A missing default must not silently select a different recipient.
    if (index < 0) return { aktiv: [], fehler: [...fehler, "AI_PROVIDER (nicht verfügbar)"], auswahl };
    aktiv.unshift(...aktiv.splice(index, 1));
  }
  return { aktiv, fehler, auswahl };
}

export function fehlendeKiEinstellungen(env: Env = process.env): string[] {
  return konfiguration(env).fehler;
}

export function leseKiEinstellungen(env: Env = process.env, auswahl: string | null = null): KiEinstellungen | null {
  const config = konfiguration(env);
  // Only legacy single-provider clients may omit the header. No fallback on a bad selection.
  if (auswahl === null) return config.auswahl ? null : config.aktiv[0] ?? null;
  return config.aktiv.find((ki) => ki.anbieter === auswahl) ?? null;
}

export function meldeKiEinstellungen(env: Env = process.env) {
  const { aktiv, fehler, auswahl } = konfiguration(env);
  for (const ki of aktiv) console.info(`KI aktiv: ${ki.anbieter}, Modell ${ki.modell}${ki.effort ? `, Effort ${ki.effort}` : ""}.`);
  if (fehler.length && (auswahl || KI_VARIABLEN.some((name) => wert(env, name)))) {
    console.warn(`KI ${aktiv.length ? "teilweise aktiv" : "deaktiviert"}. Fehlende Einstellungen: ${fehler.join(", ")}`);
  }
}

// Read on the server at request time. Never spread a KiEinstellungen into page props.
export function getAiCapabilities(env: Env = process.env) {
  const optionen: KiOption[] = konfiguration(env).aktiv.map(({ anbieter: id }) => ({
    id, name: ANBIETER_NAMEN[id], speicherort: wert(env, `AI_STORAGE_${id.toUpperCase()}`) || null,
  }));
  return { advice: optionen.length > 0, optionen, serverort: wert(env, "APP_SERVER_LOCATION") || null };
}
