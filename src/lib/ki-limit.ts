import { clientIp } from "./proxy";
export { clientIp } from "./proxy";
import { NextResponse } from "next/server";
import { getKontoDienste } from "./konto-dienste";
import { erstelleLimiter } from "./limiter";

// Caps AI requests per member account or, without login, per client IP address.
// Municipal offices often share one IP address, so the anonymous limit stays generous;
// it guards against scripted cost abuse, not normal use. Limits live in process memory.

export const KI_LIMITS = {
  anonym: { max: 120, fensterMs: 15 * 60_000 },
  mitglied: { max: 240, fensterMs: 15 * 60_000 },
} as const;

const speicher = globalThis as typeof globalThis & { __kompassKiLimiter?: ReturnType<typeof erstelleLimiter> };
export function kiLimiter() {
  return (speicher.__kompassKiLimiter ??= erstelleLimiter());
}

function ganzzahl(name: string, standard: number, max: number) {
  const value = process.env[name];
  const n = Number(value);
  return value && /^\d+$/.test(value) && Number.isSafeInteger(n) && n > 0 && n <= max ? n : standard;
}

function begrenzt(warten: number) {
  return NextResponse.json(
    { code: "RATE_LIMITED", error: "Zu viele KI-Anfragen. Bitte versuchen Sie es in einigen Minuten erneut." },
    { status: 429, headers: { "Retry-After": String(warten) } },
  );
}

/** Returns a 429 response when the caller exceeded its AI request limit, otherwise null. */
export async function pruefeKiLimit(req: Request): Promise<Response | null> {
  let schluessel = `ip:${clientIp(req.headers)}`;
  // Workshops with many participants behind one address can raise the anonymous limit.
  let grenze: { max: number; fensterMs: number } = { ...KI_LIMITS.anonym, max: ganzzahl("KI_IP_MAX_REQUESTS", KI_LIMITS.anonym.max, 100_000) };
  try {
    const dienste = getKontoDienste();
    if (dienste) {
      const sitzung = await dienste.auth.api.getSession({ headers: req.headers, query: { disableRefresh: true } });
      if (sitzung) { schluessel = `konto:${sitzung.user.id}`; grenze = KI_LIMITS.mitglied; }
    }
  } catch (error) {
    console.error("Sitzung für KI-Limit nicht lesbar:", error);
  }
  const warten = kiLimiter().zaehle(schluessel, grenze);
  if (warten !== null) return begrenzt(warten);
  const gesamt = kiLimiter().zaehle("gesamt", { max: ganzzahl("KI_GLOBAL_MAX_REQUESTS", 1200, 100_000), fensterMs: 15 * 60_000 });
  return gesamt === null ? null : begrenzt(gesamt);
}

/**
 * How long a request waits for a free provider slot before it answers 429. When many people
 * finish the questionnaire together, each results page asks for up to five explanations at once.
 */
export const KI_WARTEZEIT_MS = 90_000;

interface Wartende { client: string; weiter: () => void }
/** Running provider calls per client, and the waiting requests. `gibWeiter` keeps their order. */
const parallel = globalThis as typeof globalThis & { __kompassKiAktiv?: Map<string, number>; __kompassKiWartende?: Wartende[] };
const aktive = () => (parallel.__kompassKiAktiv ??= new Map());
const wartende = () => (parallel.__kompassKiWartende ??= []);

function zaehleAktive(client: string, differenz: 1 | -1) {
  const anzahl = (aktive().get(client) ?? 0) + differenz;
  if (anzahl > 0) aktive().set(client, anzahl); else aktive().delete(client);
}

/**
 * A freed slot goes to the waiting client with the fewest running calls, then in the order of the
 * list, where the client that just finished moves to the end. Otherwise one address could queue
 * its whole request budget and keep everyone else waiting.
 */
function gibWeiter(fertig: string) {
  const liste = wartende();
  liste.sort((a, b) => Number(a.client === fertig) - Number(b.client === fertig));
  const belegt = ({ client }: Wartende) => aktive().get(client) ?? 0;
  const naechste = liste.reduce<Wartende | undefined>((beste, w) => beste && belegt(beste) <= belegt(w) ? beste : w, undefined);
  if (!naechste) return;
  liste.splice(liste.indexOf(naechste), 1);
  zaehleAktive(naechste.client, 1);
  naechste.weiter();
}

/** False after the wait time or when the browser gives up. With true, the slot is already taken. */
function warteAufSlot(req: Request, client: string, wartezeitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const aufraeumen = () => { clearTimeout(timer); req.signal.removeEventListener("abort", aufgeben); };
    const eintrag: Wartende = { client, weiter: () => { aufraeumen(); resolve(true); } };
    const aufgeben = () => {
      const i = wartende().indexOf(eintrag);
      if (i >= 0) wartende().splice(i, 1);
      aufraeumen();
      resolve(false);
    };
    const timer = setTimeout(aufgeben, wartezeitMs);
    req.signal.addEventListener("abort", aufgeben, { once: true });
    wartende().push(eintrag);
  });
}

/** Hold a slot until the provider response (including a stream) ends; waits for one while all are taken. */
export async function reserviereKiAnfrage(req: Request, wartezeitMs = KI_WARTEZEIT_MS): Promise<{ signal: AbortSignal; beenden: () => void } | Response> {
  if (req.signal.aborted) return begrenzt(1);
  const client = clientIp(req.headers);
  const belegt = [...aktive().values()].reduce((summe, anzahl) => summe + anzahl, 0);
  if (belegt < ganzzahl("KI_MAX_PARALLEL", 8, 64) && wartende().length === 0) zaehleAktive(client, 1);
  else if (!await warteAufSlot(req, client, wartezeitMs)) return begrenzt(1);
  let beendet = false;
  return {
    // Websuche im Chat und längere Kataloge brauchen mehr als eine Minute.
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(150_000)]),
    beenden() {
      if (beendet) return;
      beendet = true;
      zaehleAktive(client, -1);
      gibWeiter(client);
    },
  };
}
