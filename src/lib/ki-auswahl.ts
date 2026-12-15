/** Public information only. Keys, model IDs and effort stay on the server. */
export const KI_ANBIETER = ["mistral", "anthropic", "openai"] as const;
export type KiAnbieter = typeof KI_ANBIETER[number];

export interface KiOption {
  id: KiAnbieter;
  name: string;
  speicherort: string | null;
}

export function anbieterLabel(option: KiOption) {
  return option.speicherort ? `${option.name} (${option.speicherort})` : option.name;
}

/** Only a fresh assessment gets a default. Never forward an old conversation to a substitute. */
export function kiBeimStart(optionen: KiOption[], initial?: { kiAnbieter?: KiAnbieter | null }): KiAnbieter | null {
  if (!initial) return optionen[0]?.id ?? null;
  return optionen.find((o) => o.id === initial.kiAnbieter)?.id ?? null;
}
