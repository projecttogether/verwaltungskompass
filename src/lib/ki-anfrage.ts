import { NextResponse } from "next/server";
import type { z } from "zod";
import { leseKiEinstellungen } from "./ai-config";
import { erzeugeKiText, streameKiText, type KiAuftrag, type KiEnde, type KiRoute } from "./ki-anbieter";
import { leseKiAnfrage } from "./beratung-anfrage";
import { pruefeKiLimit, reserviereKiAnfrage } from "./ki-limit";
import { readAdvicePrompt } from "./beratung-prompt";
import { CHAT_ENDE } from "./beratung-http";
import { ohneGedankenstriche, ohneGedankenstricheImStrom } from "./gedankenstriche";

/** What an advice route asks the provider for. */
export interface KiAufgabe {
  /**
   * Send the advice prompt (beratung-prompt.ts) as the first, unchanged block, so providers
   * can cache it across requests, routes and users.
   */
  mitBeratungsPrompt?: boolean;
  /** Instructions for this request only; they follow the advice prompt. */
  anweisungen?: string;
  nachrichten: KiAuftrag["nachrichten"];
  maxTokens: number;
  /** Also cache the conversation so the next chat turn can reuse it. */
  verlaufCachen?: boolean;
  /** Let the model search the web; only Anthropic supports it, other providers answer without. */
  websuche?: KiAuftrag["websuche"];
  /**
   * Turns the complete reply into the response; an error answers 500. Without it, the reply
   * streams as text that ends with `CHAT_ENDE` and how the reply ended (beratung-http.ts).
   */
  antwort?(text: string): Response;
}

export interface KiRouteAuftrag<S extends z.ZodType> {
  route: KiRoute;
  schema: S;
  /**
   * Derives the evidence and builds the provider request from a valid body, or answers
   * directly, for example with 400 for invalid answers. Runs before a provider slot is taken,
   * so waiting for municipal data does not hold one.
   */
  vorbereiten(body: z.output<S>): KiAufgabe | Response | Promise<KiAufgabe | Response>;
}

const hatDokumente = (body: unknown) =>
  typeof body === "object" && body !== null && "dokumente" in body && Array.isArray(body.dokumente) && body.dokumente.length > 0;

/** JSON.parse quotes the text around the error, here a piece of the reply. */
function istJsonFehler(fehler: unknown): boolean {
  return fehler instanceof Error && (fehler instanceof SyntaxError || istJsonFehler(fehler.cause));
}

const nichtVerfuegbar = () => NextResponse.json({ error: "KI-Beratung ist derzeit nicht verfügbar." }, { status: 500 });

/**
 * Answers an advice request in a fixed order: AI settings (503), JSON content type (415), request
 * budget (429), body and schema (413/400), the route's preparation, a provider slot (waits up to
 * 90 seconds, then 429), the provider call, and the response. Dashes in the reply become commas
 * (gedankenstriche.ts). The slot is given back on every path, also when the browser cancels a
 * streamed reply. A request whose body has `dokumente` never searches the web, never caches the
 * conversation and never logs the provider's error, whatever the route asks for. Broken JSON in a
 * reply is never quoted in the log.
 */
export async function beantworteKiAnfrage<S extends z.ZodType>(req: Request, auftrag: KiRouteAuftrag<S>): Promise<Response> {
  const ki = leseKiEinstellungen(process.env, req.headers.get("X-KI-Anbieter"));
  if (!ki) {
    return NextResponse.json({ code: "AI_UNAVAILABLE", error: "Die gewählte KI-Beratung ist nicht verfügbar." }, { status: 503 });
  }
  // Other websites can send JSON only after a CORS preflight, which this app never grants. Without
  // this check, any page could start paid AI calls from its visitors' browsers.
  if (!/^application\/json\s*(;|$)/i.test(req.headers.get("Content-Type") ?? "")) {
    return NextResponse.json({ error: "Ungültige Beratungsanfrage." }, { status: 415 });
  }
  const limit = await pruefeKiLimit(req);
  if (limit) return limit;

  const body = await leseKiAnfrage(req, auftrag.schema);
  if (body instanceof Response) return body;
  const vertraulich = hatDokumente(body);
  // Provider errors can echo request data. Keep document text out of logs and stream errors.
  // Without documents, the conversation can still quote one attached earlier.
  const fehler = (e: unknown) => vertraulich ? new Error("Fehler bei einer Anfrage mit Dokumenten.")
    : istJsonFehler(e) ? new Error("Die KI-Antwort enthält ungültiges JSON.") : e;
  const aufgabe = await auftrag.vorbereiten(body);
  if (aufgabe instanceof Response) return aufgabe;

  const slot = await reserviereKiAnfrage(req);
  if (slot instanceof Response) return slot;
  const anfrage: Omit<KiAuftrag, "signal"> = {
    route: auftrag.route,
    gemeinsameAnweisungen: aufgabe.mitBeratungsPrompt ? readAdvicePrompt() : undefined,
    anweisungen: aufgabe.anweisungen,
    nachrichten: aufgabe.nachrichten,
    maxTokens: aufgabe.maxTokens,
    verlaufCachen: aufgabe.verlaufCachen && !vertraulich,
    websuche: vertraulich ? undefined : aufgabe.websuche,
  };

  if (!aufgabe.antwort) {
    const abbruch = new AbortController();
    let ende: KiEnde | null = null;
    // Delegation keeps how the reply ended and still ends the provider call when the loop exits early.
    const text = (async function* () { ende = yield* streameKiText(ki, { ...anfrage, signal: AbortSignal.any([slot.signal, abbruch.signal]) }); })();
    const readable = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        try {
          for await (const teil of ohneGedankenstricheImStrom(text)) controller.enqueue(enc.encode(teil.replaceAll(CHAT_ENDE, "")));
          // Only a call the provider ended gets this end; the browser treats a stream without it as broken off.
          controller.enqueue(enc.encode(CHAT_ENDE + ende));
          controller.close();
        } catch (error) {
          console.error(`KI-Anbieter-Fehler (${auftrag.route}):`, fehler(error));
          controller.error(fehler(error));
        } finally {
          slot.beenden();
        }
      },
      cancel() { abbruch.abort(); slot.beenden(); },
    });
    return new Response(readable, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    });
  }

  let text: string;
  try {
    text = await erzeugeKiText(ki, { ...anfrage, signal: slot.signal });
  } catch (error) {
    console.error(`KI-Anbieter-Fehler (${auftrag.route}):`, fehler(error));
    return nichtVerfuegbar();
  } finally {
    slot.beenden();
  }
  try {
    return aufgabe.antwort(ohneGedankenstriche(text));
  } catch (error) {
    // For example a catalogue that fails validation; the browser keeps its last accepted one.
    console.error(`Ungültige KI-Antwort (${auftrag.route}):`, fehler(error));
    return nichtVerfuegbar();
  }
}
