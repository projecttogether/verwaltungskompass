import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { KiEinstellungen } from "./ai-config";
import { WEBSUCHE, WEBSUCHE_ANLEITUNG, KATALOG_WEBSUCHE, MAX_FORTSETZUNGEN, quellenAnhang } from "./websuche";

// Provider calls for the advice routes. Both adapters put the shared advice prompt first,
// unchanged, so the provider can serve it from its prompt cache across requests, routes
// and users. Every call logs one usage line without user content.

export type KiRoute = "chat" | "katalog" | "erklaerung" | "umsetzung" | "bericht";

export interface KiAuftrag {
  route: KiRoute;
  /** Identical for every request and route; providers cache it as a shared prefix. */
  gemeinsameAnweisungen?: string;
  /** Instructions for this request only, placed after the shared prefix. */
  anweisungen?: string;
  nachrichten: { role: "user" | "assistant"; content: string }[];
  maxTokens: number;
  /** Also cache the conversation so the next turn of a chat can reuse it. */
  verlaufCachen?: boolean;
  /**
   * Anthropic's server-side web search with its instructions. OpenAI and Mistral requests
   * ignore it and answer without searching.
   */
  websuche?: "chat" | { katalogTreffer: Map<string, string | null> };
  signal: AbortSignal;
}

/** Token counts as the provider reported them; null when the call ended before it reported. */
export interface KiNutzung {
  /** All input tokens of the request, including cached ones. */
  eingabeGesamt: number | null;
  cacheGelesen: number | null;
  cacheGeschrieben: number | null;
  /** Output tokens, including any reasoning tokens. */
  ausgabe: number | null;
  /** Provider stop reason, or "abgebrochen"/"fehler" when the call did not finish. */
  ende: string | null;
}

/** How a reply ended: in full, or cut off before its end. A call that does not finish throws instead. */
export type KiEnde = "vollstaendig" | "abgeschnitten";

/**
 * Stop reasons of a reply that is not finished: the output limit (Anthropic `max_tokens`, OpenAI
 * `max_output_tokens`, Mistral `length`), the context window, and a web search still paused
 * after the last resumption.
 */
const ABGESCHNITTEN = new Set(["max_tokens", "max_output_tokens", "length", "model_context_window_exceeded", "pause_turn"]);

/** OpenAI routes requests with the same key and prefix to the same cache. */
const OPENAI_CACHE_SCHLUESSEL = "verwaltungskompass-beratung";

/**
 * The SDKs write broken stream chunks, and at debug level whole requests, to the console by
 * themselves. Both can repeat documents or the conversation. Failures still throw, and
 * ki-anfrage.ts logs them without that text. Also overrides ANTHROPIC_LOG and OPENAI_LOG.
 */
const CLIENT = { timeout: 120_000, maxRetries: 0, logLevel: "off" } as const;

/**
 * What may go to the log of a provider's error. Its message can repeat the request, so only the
 * status, codes and request ID remain; the provider's console shows the rest under that ID.
 * Connection errors keep their message and the network's code, but not their cause.
 */
export function ohneAnbietertext(fehler: unknown): unknown {
  const sdk = fehler instanceof Anthropic.APIError || fehler instanceof OpenAI.APIError;
  if (!sdk) return fehler;
  if (fehler.status === undefined && fehler.error === undefined) {
    const netz = netzcode(fehler.cause);
    return fehler.cause ? new Error(`${fehler.message}${netz ? ` (${netz})` : ""}`) : fehler;
  }
  const code = fehler instanceof OpenAI.APIError ? [fehler.code, fehler.param] : [fehler.errorCode];
  const angaben = [fehler.type, ...code, fehler.requestID].filter((wert) => typeof wert === "string" && /^[\w.:[\]-]{1,80}$/.test(wert));
  return new Error(`Antwort des KI-Anbieters: ${[fehler.status ? `HTTP ${fehler.status}` : "Fehler im Stream", ...angaben].join(", ")}`);
}

/** Such as ECONNREFUSED, which fetch puts on an inner error. */
function netzcode(fehler: unknown): string | undefined {
  if (!(fehler instanceof Error)) return undefined;
  return "code" in fehler && typeof fehler.code === "string" && /^[A-Z_\d]{1,40}$/.test(fehler.code) ? fehler.code : netzcode(fehler.cause);
}

async function* anthropicText(ki: KiEinstellungen, auftrag: KiAuftrag, nutzung: KiNutzung): AsyncGenerator<string> {
  const client = new Anthropic({ apiKey: ki.apiKey, ...CLIENT });
  const system: Anthropic.TextBlockParam[] = [];
  if (auftrag.gemeinsameAnweisungen?.trim()) system.push({ type: "text", text: auftrag.gemeinsameAnweisungen, cache_control: { type: "ephemeral" } });
  if (auftrag.anweisungen?.trim()) system.push({ type: "text", text: auftrag.anweisungen });
  const { websuche } = auftrag;
  if (websuche) system.push({ type: "text", text: websuche === "chat" ? WEBSUCHE_ANLEITUNG : KATALOG_WEBSUCHE });
  let verlauf: Anthropic.MessageParam[] = auftrag.nachrichten;
  let text = "";
  const katalogTreffer = typeof websuche === "object" ? websuche.katalogTreffer : undefined;
  const zitate = katalogTreffer ?? new Map<string, string | null>();
  const summe = { eingabe: 0, gelesen: 0, geschrieben: 0, ausgabe: 0 };
  // A reply paused by the web search (pause_turn) continues with the content so far.
  for (let runde = 0; runde <= (auftrag.websuche ? MAX_FORTSETZUNGEN : 0); runde++) {
    const stream = client.messages.stream({
      model: ki.modell,
      max_tokens: auftrag.maxTokens,
      messages: verlauf,
      ...(system.length > 0 ? { system } : {}),
      ...(auftrag.websuche ? { tools: [WEBSUCHE] } : {}),
      // Moves a second breakpoint to the end of the conversation on every turn.
      ...(auftrag.verlaufCachen ? { cache_control: { type: "ephemeral" as const } } : {}),
      ...(ki.effort ? { output_config: { effort: ki.effort as NonNullable<Anthropic.OutputConfig["effort"]> } } : {}),
    }, { signal: auftrag.signal });
    let ausgabeRunde = 0;
    for await (const event of stream) {
      if (event.type === "message_start") {
        const usage = event.message.usage;
        summe.gelesen += usage.cache_read_input_tokens ?? 0;
        summe.geschrieben += usage.cache_creation_input_tokens ?? 0;
        summe.eingabe += usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
        ausgabeRunde = usage.output_tokens;
        Object.assign(nutzung, { eingabeGesamt: summe.eingabe, cacheGelesen: summe.gelesen, cacheGeschrieben: summe.geschrieben, ausgabe: summe.ausgabe + ausgabeRunde });
      } else if (event.type === "message_delta") {
        ausgabeRunde = event.usage.output_tokens;
        nutzung.ausgabe = summe.ausgabe + ausgabeRunde;
        nutzung.ende = event.delta.stop_reason ?? nutzung.ende;
      } else if (event.type === "content_block_delta") {
        if (event.delta.type === "text_delta") {
          text += event.delta.text;
          yield event.delta.text;
        } else if (event.delta.type === "citations_delta" && event.delta.citation.type === "web_search_result_location") {
          zitate.set(event.delta.citation.url, event.delta.citation.title);
        }
      }
    }
    summe.ausgabe += ausgabeRunde;
    const antwort = await stream.finalMessage();
    // JSON selections can refer to search hits even without inline text citations.
    if (katalogTreffer) {
      for (const block of antwort.content) {
        if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
        for (const hit of block.content) katalogTreffer.set(hit.url, hit.title);
      }
    }
    if (antwort.stop_reason !== "pause_turn") break;
    verlauf = [...verlauf, { role: "assistant", content: antwort.content }];
  }
  if (katalogTreffer && ABGESCHNITTEN.has(nutzung.ende ?? "")) throw new Error("Unvollständige Katalogantwort");
  // Follow-up questions end with answer options; there the sources stay as links in the text.
  // A cut-off reply gets no list either, so its continuation can follow its last word.
  if (websuche === "chat" && !text.includes("RÜCKFRAGE:") && !ABGESCHNITTEN.has(nutzung.ende ?? "")) {
    const anhang = quellenAnhang(text, zitate);
    if (anhang) yield anhang;
  }
}

async function* openaiText(ki: KiEinstellungen, auftrag: KiAuftrag, nutzung: KiNutzung): AsyncGenerator<string> {
  const client = new OpenAI({ apiKey: ki.apiKey, ...CLIENT });
  const input: OpenAI.Responses.EasyInputMessage[] = [];
  if (auftrag.gemeinsameAnweisungen?.trim()) input.push({ role: "developer", content: auftrag.gemeinsameAnweisungen });
  if (auftrag.anweisungen?.trim()) input.push({ role: "developer", content: auftrag.anweisungen });
  input.push(...auftrag.nachrichten);
  const stream = await client.responses.create({
    model: ki.modell,
    input,
    max_output_tokens: auftrag.maxTokens,
    // Prompt prefixes of 1,024 tokens or more are cached automatically; responses need no server-side storage.
    prompt_cache_key: OPENAI_CACHE_SCHLUESSEL,
    store: false,
    stream: true,
    ...(ki.effort ? { reasoning: { effort: ki.effort as OpenAI.ReasoningEffort } } : {}),
  }, { signal: auftrag.signal });
  let beendet = false;
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      yield event.delta;
    } else if (event.type === "response.completed" || event.type === "response.incomplete" || event.type === "response.failed") {
      const usage = event.response.usage;
      if (usage) {
        nutzung.eingabeGesamt = usage.input_tokens;
        nutzung.cacheGelesen = usage.input_tokens_details?.cached_tokens ?? 0;
        nutzung.cacheGeschrieben = usage.input_tokens_details?.cache_write_tokens ?? 0;
        nutzung.ausgabe = usage.output_tokens;
      }
      nutzung.ende = event.response.incomplete_details?.reason ?? event.response.status ?? null;
      beendet = true;
      if (event.type === "response.failed") throw new Error(`OpenAI-Antwort fehlgeschlagen: ${event.response.error?.code ?? "ohne Angabe"}`);
    } else if (event.type === "error") {
      throw new Error(`OpenAI-Stream-Fehler: ${event.code ?? "ohne Angabe"}`);
    }
  }
  // The SDK ends iteration quietly on abort; partial text must not count as an answer.
  if (!beendet) throw new Error(auftrag.signal.aborted ? "OpenAI-Anfrage abgebrochen" : "OpenAI-Stream ohne Abschluss beendet");
}

/** Mistral's chat API follows OpenAI's Chat Completions. MISTRAL_BASE_URL points tests at a local server. */
const MISTRAL_URL = "https://api.mistral.ai/v1";

/** Reasoning models stream content as chunks of thinking and text; only the text is the answer. */
function mistralTextteil(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((teil) => teil?.type === "text" && typeof teil.text === "string" ? teil.text : "").join("");
}

async function* mistralText(ki: KiEinstellungen, auftrag: KiAuftrag, nutzung: KiNutzung): AsyncGenerator<string> {
  const client = new OpenAI({ apiKey: ki.apiKey, baseURL: process.env.MISTRAL_BASE_URL?.trim() || MISTRAL_URL, ...CLIENT });
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  // Mistral caches repeated prompt prefixes automatically, so the shared prompt goes first.
  if (auftrag.gemeinsameAnweisungen?.trim()) messages.push({ role: "system", content: auftrag.gemeinsameAnweisungen });
  if (auftrag.anweisungen?.trim()) messages.push({ role: "system", content: auftrag.anweisungen });
  messages.push(...auftrag.nachrichten);
  const stream = await client.chat.completions.create({
    model: ki.modell,
    messages,
    max_tokens: auftrag.maxTokens,
    stream: true,
    ...(ki.effort ? { reasoning_effort: ki.effort as OpenAI.ReasoningEffort } : {}),
  }, { signal: auftrag.signal });
  let beendet = false;
  for await (const chunk of stream) {
    const wahl = chunk.choices[0];
    const text = mistralTextteil(wahl?.delta?.content);
    if (text) yield text;
    if (chunk.usage) {
      nutzung.eingabeGesamt = chunk.usage.prompt_tokens;
      nutzung.cacheGelesen = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
      nutzung.cacheGeschrieben = 0; // Mistral does not report cache writes.
      nutzung.ausgabe = chunk.usage.completion_tokens;
    }
    if (wahl?.finish_reason) {
      nutzung.ende = wahl.finish_reason;
      beendet = true;
      if ((wahl.finish_reason as string) === "error") throw new Error("Mistral-Antwort fehlgeschlagen");
    }
  }
  // As with OpenAI, the SDK ends iteration quietly on abort; partial text must not count as an answer.
  if (!beendet) throw new Error(auftrag.signal.aborted ? "Mistral-Anfrage abgebrochen" : "Mistral-Stream ohne Abschluss beendet");
}

const ANBIETER = { anthropic: anthropicText, openai: openaiText, mistral: mistralText };

/**
 * Streams the answer text, returns how it ended, and logs token usage when the call ends,
 * also after an abort.
 */
export async function* streameKiText(ki: KiEinstellungen, auftrag: KiAuftrag): AsyncGenerator<string, KiEnde> {
  const start = Date.now();
  const nutzung: KiNutzung = { eingabeGesamt: null, cacheGelesen: null, cacheGeschrieben: null, ausgabe: null, ende: null };
  try {
    yield* ANBIETER[ki.anbieter](ki, auftrag, nutzung);
  } finally {
    nutzung.ende ??= auftrag.signal.aborted ? "abgebrochen" : "fehler";
    console.info(`KI-Nutzung ${JSON.stringify({ route: auftrag.route, anbieter: ki.anbieter, modell: ki.modell, ...nutzung, dauerMs: Date.now() - start })}`);
  }
  return ABGESCHNITTEN.has(nutzung.ende) ? "abgeschnitten" : "vollstaendig";
}

export async function erzeugeKiText(ki: KiEinstellungen, auftrag: KiAuftrag): Promise<string> {
  let text = "";
  for await (const teil of streameKiText(ki, auftrag)) text += teil;
  return text;
}
