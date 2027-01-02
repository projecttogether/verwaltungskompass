import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { dokumentTexte } from "../src/lib/dokumente";
import { beantworteKiAnfrage } from "../src/lib/ki-anfrage";
import { setzeEnv } from "./fixtures";

test("documents rule out web search, conversation caching and logged provider errors, whatever the route asks for", async (t) => {
  const captured: { tools?: unknown; cache_control?: unknown }[] = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    captured.push(body);
    // Like some providers, the error repeats the request.
    res.writeHead(400, { "Content-Type": "application/json" });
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
        vorbereiten: () => ({ nachrichten: [{ role: "user", content: "Interne Notiz" }], maxTokens: 10, verlaufCachen: true, websuche: "chat" }),
        ...(streamt ? {} : { antwort: (text: string) => Response.json(text) }),
      });
      const mitDokumenten = Boolean(dokumente?.length);
      const fehler = await res.text().then(() => "", String);
      assert.equal(captured.at(-1)!.tools === undefined, mitDokumenten);
      assert.equal(captured.at(-1)!.cache_control === undefined, mitDokumenten);
      assert.equal(String(log.mock.calls.at(-1)!.arguments[1]).includes("Interne Notiz"), !mitDokumenten);
      if (mitDokumenten) assert.doesNotMatch(fehler, /Interne Notiz/);
    }
  }
});
