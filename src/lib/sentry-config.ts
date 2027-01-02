import type * as Sentry from "@sentry/nextjs";
import type { Breadcrumb, ErrorEvent, EventHint, NodeOptions } from "@sentry/nextjs";
import { ABFRAGE, ohneAbfragewerte, ohneAbgelehntenWert } from "./protokoll";

// Optional error reports to Sentry (docs/deployment.md, "Error reports"). SENTRY_DSN turns
// them on; the SDK itself reads SENTRY_ENVIRONMENT, SENTRY_RELEASE and
// SENTRY_TRACES_SAMPLE_RATE. Only the server reports: browsers never contact Sentry.

type Umgebung = Record<string, string | undefined>;

export function sentryAktiv(env: Umgebung = process.env): boolean {
  return Boolean(env.SENTRY_DSN?.trim());
}

const E_MAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[a-z]{2,}/gi;

/** Error text without SQL or e-mail addresses. Drizzle appends the query and its parameters to its messages. */
export function bereinigeFehlertext(text: string): string {
  const abfrage = text.indexOf(ABFRAGE);
  const ohneAbfrage = abfrage === -1 ? text : `${text.slice(0, abfrage)}Failed query (details removed)`;
  return ohneAbfrage.replace(E_MAIL, "[E-Mail]");
}

// Raised when a visitor leaves or a newer advice request replaces a running one.
const ABBRUCH = /^(Request was aborted\.|This operation was aborted|\S+-Anfrage abgebrochen)$/;

function istAbbruch(fehler: unknown): boolean {
  return fehler instanceof Error && (fehler.name === "AbortError" || ABBRUCH.test(fehler.message));
}

const ohneEinladung = <T,>(teil: T): T =>
  JSON.parse(JSON.stringify(teil).replace(/(einladung(?:\/|%2F))(?!\[)[^/?#&%"\\\s]+/gi, "$1[id]")) as T;

/**
 * An invitation link admits whoever holds it, so its ID leaves every page address. The SDK adds
 * addresses to reports, traces and their headers, some of them after `beforeSend` and
 * `beforeSendSpan`, so this runs on the finished package.
 */
const einladungenEntfernen: Extract<NodeOptions["integrations"], unknown[]>[number] = {
  name: "EinladungenEntfernen",
  setup(client) {
    client.on("beforeEnvelope", (umschlag) => {
      umschlag[0] = ohneEinladung(umschlag[0]);
      for (const teil of umschlag[1]) {
        if (typeof teil[1] === "object" && !ArrayBuffer.isView(teil[1])) teil[1] = ohneEinladung(teil[1]);
      }
    });
  },
};

function bereinigeEreignis(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  if (istAbbruch(hint.originalException)) return null;
  const ausnahmen = event.exception?.values ?? [];
  // A failed query arrives together with its cause, the error of the database itself.
  const abfrage = ausnahmen.some(({ value }) => value?.includes(ABFRAGE));
  for (const ausnahme of ausnahmen) {
    if (ausnahme.value) ausnahme.value = bereinigeFehlertext(abfrage ? ohneAbgelehntenWert(ausnahme.value) : ausnahme.value);
  }
  if (event.message) event.message = bereinigeFehlertext(event.message);
  if (event.extra && Array.isArray(event.extra.arguments)) {
    event.extra.arguments = event.extra.arguments.filter((wert) => typeof wert === "string").map(bereinigeFehlertext);
  }
  return event;
}

/**
 * SDK options. Nothing that identifies visitors or holds their answers is collected: no user,
 * cookies, headers, bodies, query strings, database parameters, local variables, AI inputs or
 * outputs, or console breadcrumbs.
 */
export function sentryOptionen(): NodeOptions {
  return {
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      queues: false,
    },
    beforeBreadcrumb: (breadcrumb: Breadcrumb) => (breadcrumb.category === "console" ? null : breadcrumb),
    beforeSend: bereinigeEreignis,
    integrations: [einladungenEntfernen],
  };
}

const FARBE = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, "g");

/**
 * Reports console.error calls, which is how the app records the failures it handles. Only the
 * text arguments go along: error objects can hold a query's parameters or a provider response.
 * Next.js logs each error from rendering and route handlers as console.error("⨯", error);
 * onRequestError reports those as unhandled, with the route. Sentry reports an error object
 * only once, so the logged copy is skipped here rather than filtered later.
 * A call without an error object is reported as an error named "console.error" with the
 * call's text: Sentry would title a plain message after the function that logged it.
 */
export function meldeKonsolenfehler(
  melder: Pick<typeof Sentry, "captureException">,
  konsole: Pick<Console, "error"> = console,
): void {
  const ausgeben = konsole.error.bind(konsole);
  const melde = (...argumente: unknown[]) => {
    ausgeben(...argumente);
    const [erstes] = argumente;
    if (typeof erstes === "string" && erstes.replace(FARBE, "") === "⨯") return;
    const texte = argumente.filter((wert): wert is string => typeof wert === "string");
    let fehler = argumente.find((wert) => wert instanceof Error);
    if (!fehler) {
      fehler = new Error(texte.join(" "));
      fehler.name = "console.error";
      Error.captureStackTrace(fehler, melde);
    }
    melder.captureException(ohneAbfragewerte(fehler), { level: "error", extra: { arguments: texte } });
  };
  konsole.error = melde;
}
