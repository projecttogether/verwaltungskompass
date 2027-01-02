import { AsyncLocalStorage } from "node:async_hooks";

/** Expired counters are removed at least this often, so client IPs and addresses do not linger in memory. */
export const LIMITER_BEREINIGUNG_MS = 60_000;

// On globalThis because Next.js bundles the server start separately from the routes.
const start = globalThis as typeof globalThis & { __kompassStartKontext?: <T>(arbeit: () => T) => T };

/** Call once at server start, outside any request. */
export function merkeStartKontext() {
  start.__kompassStartKontext ??= AsyncLocalStorage.snapshot();
}

// A timer keeps the async context it starts in. Started inside a request, it would hold that
// request's headers and body for as long as it runs.
function imStartKontext<T>(arbeit: () => T): T {
  return start.__kompassStartKontext ? start.__kompassStartKontext(arbeit) : arbeit();
}

// Fixed-window counter. When capacity is exhausted, refuse new identities rather
// than evicting active counters, which would let identity churn reset a limit.
export function erstelleLimiter(jetzt: () => number = Date.now, maxEintraege = 10_000) {
  const fenster = new Map<string, { bis: number; anzahl: number }>();
  let naechsteBereinigung = -Infinity;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Removes expired counters. Returns the earliest end of the remaining windows. */
  function bereinige(t = jetzt()): number {
    let fruehestesEnde = Infinity;
    for (const [k, v] of fenster) {
      if (t >= v.bis) fenster.delete(k);
      else fruehestesEnde = Math.min(fruehestesEnde, v.bis);
    }
    naechsteBereinigung = t + LIMITER_BEREINIGUNG_MS;
    // The timer only runs while there is something to remove, so an idle limiter holds nothing.
    if (fenster.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
    return fruehestesEnde;
  }

  return {
    zaehle(schluessel: string, grenze: { max: number; fensterMs: number }): number | null {
      const t = jetzt();
      // Requests also sweep, so cleanup keeps up under load and with an injected clock.
      if (t >= naechsteBereinigung) bereinige(t);
      const aktuell = fenster.get(schluessel);
      if (aktuell && t < aktuell.bis) {
        if (aktuell.anzahl >= grenze.max) return Math.max(1, Math.ceil((aktuell.bis - t) / 1000));
        aktuell.anzahl++;
        return null;
      }
      if (fenster.size >= maxEintraege) {
        const fruehestesEnde = bereinige(t);
        if (fenster.size >= maxEintraege) return Math.max(1, Math.ceil((fruehestesEnde - t) / 1000));
      }
      fenster.set(schluessel, { bis: t + grenze.fensterMs, anzahl: 1 });
      if (!timer) {
        // Without further requests, expired counters still go within a minute.
        timer = imStartKontext(() => setInterval(() => bereinige(), LIMITER_BEREINIGUNG_MS));
        timer.unref?.();
      }
      return null;
    },
    /** Number of stored counters, expired ones included until the next cleanup. */
    get groesse() { return fenster.size; },
    zuruecksetzen() {
      fenster.clear();
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
