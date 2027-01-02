import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { z } from "zod";
import { dokumentTexte } from "../src/lib/dokumente";
import { ohneAnbietertext } from "../src/lib/ki-anbieter";
import { beantworteKiAnfrage } from "../src/lib/ki-anfrage";
import { kiLimiter } from "../src/lib/ki-limit";
import { setzeKontoDiensteFuerTests } from "../src/lib/konto-dienste";
import { setzeEnv } from "./fixtures";

test("documents rule out web search and conversation caching, and a logged provider error never repeats the request", async (t) => {
  const captured: { tools?: unknown; cache_control?: unknown }[] = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    captured.push(body);
    // Like some providers, the error repeats the request.
    res.writeHead(400, { "Content-Type": "application/json", "request-id": "req_123" });
    res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: body.messages[0].content } }));
  });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  t.after(() => new Promise((fertig) => server.close(fertig)));
  setzeEnv(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "test", AI_MODEL: "test", AI_PROVIDER: "anthropic" });
  t.mock.method(console, "info", () => {});
  const log = t.mock.method(console, "error", () => {});

  const schema = z.object({ dokumente: dokumentTexte.optional() });
  for (const streamt of [true, false]) {
    for (const dokumente of [undefined, [], ["Interne Notiz"]]) {
      const req = new Request("http://localhost/api/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dokumente }) });
      const res = await beantworteKiAnfrage(req, {
        route: "chat", schema,
        vorbereiten: () => ({ nachrichten: [{ role: "user", content: "Interne Notiz" }], maxTokens: 10, verlaufCachen: true, websuche: "chat", ...(streamt ? {} : { antwort: (text: string) => Response.json(text) }) }),
      });
      const mitDokumenten = Boolean(dokumente?.length);
      const fehler = await res.text().then(() => "", String);
      assert.equal(captured.at(-1)!.tools === undefined, mitDokumenten);
      assert.equal(captured.at(-1)!.cache_control === undefined, mitDokumenten);
      // Without attachments the conversation can still quote one.
      assert.doesNotMatch(inspect(log.mock.calls.at(-1)!.arguments, { depth: 10, showHidden: true }) + fehler, /Interne Notiz/);
      assert.equal(String(log.mock.calls.at(-1)!.arguments[1]), "Error: Antwort des KI-Anbieters: HTTP 400, invalid_request_error, req_123");
    }
  }
});

test("a damaged provider stream or reply leaves no reply text in the log, from any provider", async (t) => {
  const geheim = "Haushaltsentwurf Musterstadt";
  let antwort = "";
  const server = createServer((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(antwort);
  });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  t.after(() => new Promise((fertig) => server.close(fertig)));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setzeEnv(t, {
    ANTHROPIC_BASE_URL: url, OPENAI_BASE_URL: url, MISTRAL_BASE_URL: url, ANTHROPIC_LOG: "debug", OPENAI_LOG: "debug",
    ANTHROPIC_API_KEY: "test", OPENAI_API_KEY: "test", MISTRAL_API_KEY: "test", AI_MODEL: "test",
  });
  const ausgaben = (["error", "warn", "info", "log", "debug"] as const).map((art) => t.mock.method(console, art, () => {}));
  const protokoll = () => inspect(ausgaben.flatMap((m) => m.mock.calls.flatMap((c) => c.arguments)), { depth: 10 });

  const schema = z.object({ dokumente: dokumentTexte.optional() });
  const frage = (dokumente: string[] | undefined, lies?: (text: string) => Response) => beantworteKiAnfrage(
    new Request("http://localhost/api/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dokumente }) }),
    { route: "chat", schema, vorbereiten: () => ({ nachrichten: [{ role: "user", content: geheim }], maxTokens: 10, ...(lies && { antwort: lies }) }) },
  );

  // The chunk is cut off in the middle of its JSON.
  for (const anbieter of ["anthropic", "openai", "mistral"]) {
    process.env.AI_PROVIDER = anbieter;
    antwort = `event: content_block_delta\ndata: {"type":"x", ${geheim}\n\n`;
    for (const dokumente of [[geheim], undefined]) {
      for (const lies of [undefined, (text: string) => Response.json(text)]) {
        await (await frage(dokumente, lies)).text().catch(() => "");
        assert.match(protokoll(), /KI-Anbieter-Fehler \(chat\)/, "the app still logs the failure itself");
        assert.ok(!protokoll().includes("Haushalt"), `${anbieter}, ${dokumente ? "with" : "without"} documents: ${protokoll()}`);
        for (const m of ausgaben) m.mock.resetCalls();
      }
    }
  }

  // The stream is fine, but the reply is not the JSON the route needs.
  process.env.AI_PROVIDER = "mistral";
  antwort = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: `{"titel": ${geheim}}` }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
  assert.equal((await frage(undefined, (text) => Response.json(JSON.parse(text)))).status, 500);
  assert.match(protokoll(), /Ungültige KI-Antwort \(chat\)/);
  assert.ok(!protokoll().includes("Haushalt"), protokoll());
});

test("another website cannot start AI calls from a visitor's browser", async (t) => {
  // Exactly what a page may send to another site without asking first (CORS safelisted).
  setzeEnv(t, { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test", AI_MODEL: "test", KI_IP_MAX_REQUESTS: "1", KI_ANBIETER: undefined });
  setzeKontoDiensteFuerTests(null);
  kiLimiter().zuruecksetzen();
  t.after(() => { setzeKontoDiensteFuerTests(undefined); kiLimiter().zuruecksetzen(); });
  const frage = (type: string | undefined) => beantworteKiAnfrage(
    new Request("http://localhost/api/test", { method: "POST", headers: { Origin: "https://fremd.example", ...(type && { "Content-Type": type }) }, body: new TextEncoder().encode("{}") }),
    { route: "chat", schema: z.object({}), vorbereiten: () => Response.json("angenommen") },
  );
  for (const type of ["text/plain", "text/plain; application/json", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp", undefined]) {
    assert.equal((await frage(type)).status, 415, type);
  }
  assert.equal((await frage("application/json; charset=utf-8")).status, 200, "refused requests use no budget");
});

test("provider errors keep status, codes and request ID, and errors without provider text stay whole", () => {
  const kopf = new Headers({ "x-request-id": "req_9", "request-id": "req_9" });
  const geheim = "Haushaltsentwurf Musterstadt";
  const text = (fehler: unknown) => {
    const ergebnis = ohneAnbietertext(fehler);
    assert.doesNotMatch(inspect(ergebnis, { depth: 10, showHidden: true }), /Haushalt/);
    return (ergebnis as Error).message;
  };
  assert.equal(text(OpenAI.APIError.generate(404, { error: { message: geheim, code: "model_not_found", type: "invalid_request_error", param: "model" } }, undefined, kopf)),
    "Antwort des KI-Anbieters: HTTP 404, invalid_request_error, model_not_found, model, req_9");
  // A proxy in between may answer with a page instead of JSON.
  assert.equal(text(OpenAI.APIError.generate(502, undefined, geheim, new Headers())), "Antwort des KI-Anbieters: HTTP 502");
  assert.equal(text(new Anthropic.APIError(undefined, { type: "error", error: { type: "overloaded_error", message: geheim } }, undefined, kopf)),
    "Antwort des KI-Anbieters: Fehler im Stream, overloaded_error, req_9");
  assert.equal(text(OpenAI.APIError.generate(400, { error: { message: "x", code: geheim } }, undefined, new Headers())), "Antwort des KI-Anbieters: HTTP 400", "codes with spaces are text");
  assert.equal(text(new OpenAI.APIConnectionError({ cause: new Error(geheim, { cause: Object.assign(new Error("x"), { code: "ECONNREFUSED" }) }) })), "Connection error. (ECONNREFUSED)");
  for (const fehler of [new Anthropic.APIUserAbortError(), new Error("Unvollständige Katalogantwort")]) assert.equal(ohneAnbietertext(fehler), fehler);
});
