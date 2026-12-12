import { getSession } from "better-auth/api";
import { AnfrageFehler, leseBegrenztesJson } from "@/lib/anfrage";
import { getKontoDienste } from "@/lib/konto-dienste";
import { gleicheHerkunft } from "@/lib/konto-http";
import { erstelleLimiter } from "@/lib/limiter";
import { bekannt, zaehleNutzung } from "@/lib/nutzungsstatistik";

// A separate, process-wide budget. No IP, session or account keys.
const limiter = erstelleLimiter();
const leer = () => new Response(null, { status: 204 });
const leseSitzung = getSession();

export async function POST(req: Request) {
  try {
    const dienste = getKontoDienste();
    if (!dienste) return leer();
    if (!gleicheHerkunft(req, dienste.baseURL)) return new Response(null, { status: 403 });
    const warten = limiter.zaehle("gesamt", { max: 1200, fensterMs: 60_000 });
    if (warten !== null) return new Response(null, { status: 429, headers: { "Retry-After": String(warten) } });

    const ereignis = await leseBegrenztesJson(req, 64);
    if (!bekannt(ereignis)) return leer();
    // Better Auth logs failed SQL including the session token before throwing.
    // Use its session endpoint with a quiet logger local to this lookup only.
    const auth = await dienste.auth.$context;
    const sitzung = await leseSitzung({
      method: "GET", headers: req.headers, query: { disableRefresh: true },
      context: { ...auth, logger: { ...auth.logger, error() {} } },
    });
    if (ereignis !== "anmeldung" || sitzung) await zaehleNutzung(dienste.db, dienste.jetzt(), ereignis, !!sitzung);
  } catch (error) {
    if (error instanceof AnfrageFehler) return new Response(null, { status: error.status });
    // Best effort only. Drop the count without logging request or session data.
  }
  return leer();
}
