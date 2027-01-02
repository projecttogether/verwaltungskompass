// Drizzle puts a failed query's values into the error's message, stack and `params`, and
// Postgres quotes them in `detail` and `where`. A save that fails while the database is down
// would write the whole conversation to the log, a session lookup the session token. Better
// Auth and Next.js log such errors themselves, so they are cleaned at the console.

export const ABFRAGE = "Failed query:";

function hatAbfrage(fehler: unknown): fehler is Error {
  return fehler instanceof Error && (fehler.message.includes(ABFRAGE) || hatAbfrage(fehler.cause));
}

const ohneWerte = (text: string) => text.includes(ABFRAGE) ? text.replace(/\nparams: [^]*/, "") : text;

/** Postgres errors about invalid input end with the rejected value in quotes. */
export const ohneAbgelehntenWert = (text: string) => text.replace(/: "[^]*$/, "");

/** The same error with another message. Its stack starts with the old one; if it does not, no line is safe to keep. */
function mitText(fehler: Error, text: string, grund?: unknown): Error {
  const neu = new Error(text, grund === undefined ? undefined : { cause: grund });
  const anfang = fehler.stack?.indexOf(fehler.message) ?? -1;
  neu.stack = `${fehler.name}: ${text}${anfang < 0 ? "" : fehler.stack!.slice(anfang + fehler.message.length)}`;
  return neu;
}

/** Of what the database driver reported, only message, code and call stack. */
function ursache(fehler: unknown): unknown {
  if (hatAbfrage(fehler)) return ohneAbfragewerte(fehler);
  if (!(fehler instanceof Error)) return undefined;
  const code = "code" in fehler && typeof fehler.code === "string" ? ` (${fehler.code})` : "";
  return mitText(fehler, ohneAbgelehntenWert(fehler.message) + code);
}

/** What may go to the log instead of `wert`: query errors keep their SQL text, call stack and cause, but no values. */
export function ohneAbfragewerte(wert: unknown): unknown {
  if (typeof wert === "string") return ohneWerte(wert);
  return hatAbfrage(wert) ? mitText(wert, ohneWerte(wert.message), ursache(wert.cause)) : wert;
}

/** Call once at server start, before anything else wraps the console. */
export function schuetzeProtokoll(konsole: Pick<Console, "error" | "warn"> = console): void {
  for (const art of ["error", "warn"] as const) {
    const ausgeben = konsole[art].bind(konsole);
    konsole[art] = (...argumente: unknown[]) => ausgeben(...argumente.map(ohneAbfragewerte));
  }
}
