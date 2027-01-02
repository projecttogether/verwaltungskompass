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

/** Of what the database driver reported, only message and code. */
function ursache(fehler: unknown): unknown {
  if (hatAbfrage(fehler)) return ohneAbfragewerte(fehler);
  if (!(fehler instanceof Error)) return undefined;
  const code = "code" in fehler && typeof fehler.code === "string" ? ` (${fehler.code})` : "";
  return ohneAbgelehntenWert(fehler.message) + code;
}

/** What may go to the log instead of `wert`: query errors keep their SQL text, call stack and cause, but no values. */
export function ohneAbfragewerte(wert: unknown): unknown {
  if (typeof wert === "string") return ohneWerte(wert);
  if (!hatAbfrage(wert)) return wert;
  const sauber = new Error(ohneWerte(wert.message), { cause: ursache(wert.cause) });
  // The stack starts with the message. If it is not there, no line is safe to keep.
  const anfang = wert.stack?.indexOf(wert.message) ?? -1;
  sauber.stack = `${wert.name}: ${sauber.message}${anfang < 0 ? "" : wert.stack!.slice(anfang + wert.message.length)}`;
  return sauber;
}

/** Call once at server start, before anything else wraps the console. */
export function schuetzeProtokoll(konsole: Pick<Console, "error" | "warn"> = console): void {
  for (const art of ["error", "warn"] as const) {
    const ausgeben = konsole[art].bind(konsole);
    konsole[art] = (...argumente: unknown[]) => ausgeben(...argumente.map(ohneAbfragewerte));
  }
}
