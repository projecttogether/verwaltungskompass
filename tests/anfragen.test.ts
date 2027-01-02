import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { NextRequest } from "next/server";
import { AnfrageFehler, leseBegrenztesJson } from "../src/lib/anfrage";
import { gleicheHerkunft } from "../src/lib/konto-http";
import { clientIp, meldeProxyEinstellung, proxyIpHeaders } from "../src/lib/proxy";
import { erstelleLimiter, LIMITER_BEREINIGUNG_MS, merkeStartKontext } from "../src/lib/limiter";
import { kiLimiter, pruefeKiLimit, reserviereKiAnfrage, KI_LIMITS } from "../src/lib/ki-limit";
import { setzeKontoDiensteFuerTests } from "../src/lib/konto-dienste";
import { anmeldecodeMail, loeschcodeMail } from "../src/lib/mail";
import { fehlendeKontoEinstellungen } from "../src/lib/konto-config";
import { MAX_KI_ANFRAGE_BYTES } from "../src/lib/beratung-anfrage";
import { waehleKiVerlauf } from "../src/lib/ki-verlauf";
import { POST as chat } from "../src/app/api/chat/route";
import { POST as katalog } from "../src/app/api/katalog/route";
import { POST as erklaerung } from "../src/app/api/erklaerung/route";
import { settle, setzeEnv } from "./fixtures";

test("body limits count streamed UTF-8 bytes, cancel early, and reject malformed input", async () => {
  const text = JSON.stringify({ text: "ä" });
  const bytes = new TextEncoder().encode(text);
  assert.deepEqual(await leseBegrenztesJson(new Request("http://localhost", { method: "POST", body: text }), bytes.length), { text: "ä" });
  let cancelled = false;
  let reads = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { reads++; controller.enqueue(new Uint8Array(8)); },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const req = new Request("http://localhost", { method: "POST", body: stream, duplex: "half" } as RequestInit);
  await assert.rejects(leseBegrenztesJson(req, 10), (e: unknown) => e instanceof AnfrageFehler && e.status === 413);
  assert.equal(cancelled, true);
  assert.equal(reads, 2, "stop reading at the first chunk above the cap");
  for (const body of ["{", "", new Uint8Array([255])]) {
    await assert.rejects(leseBegrenztesJson(new Request("http://localhost", { method: "POST", body }), 100), (e: unknown) => e instanceof AnfrageFehler && e.status === 400);
  }
  await assert.rejects(leseBegrenztesJson(new Request("http://localhost", { method: "POST", headers: { "content-length": "100" }, body: "{}" }), 10), (e: unknown) => e instanceof AnfrageFehler && e.status === 413);
});

test("account origins are exact configured origins, independent of supplied host headers", () => {
  const request = (origin: string, extra = {}) => new Request("https://app.example/api/konto", { headers: { origin, host: "evil.example", "x-forwarded-host": "evil.example", ...extra } });
  assert.equal(gleicheHerkunft(request("https://app.example"), "https://app.example"), true);
  for (const origin of ["http://app.example", "https://app.example:8443", "https://evil.example", "null", "https://app.example/path", "https://person@app.example"]) {
    assert.equal(gleicheHerkunft(request(origin), "https://app.example"), false, origin);
  }
});

test("proxy identities require explicit trust and a single valid canonical IP", (t) => {
  const old = process.env.TRUSTED_PROXY_IP_HEADER;
  t.after(() => { if (old === undefined) delete process.env.TRUSTED_PROXY_IP_HEADER; else process.env.TRUSTED_PROXY_IP_HEADER = old; });
  delete process.env.TRUSTED_PROXY_IP_HEADER;
  assert.deepEqual(proxyIpHeaders(), []);
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "192.0.2.3", "x-real-ip": "192.0.2.4" })), "unbekannt");
  process.env.TRUSTED_PROXY_IP_HEADER = "x-real-ip";
  assert.equal(clientIp(new Headers({ "x-real-ip": "192.0.2.4", "x-forwarded-for": "192.0.2.5" })), "192.0.2.4");
  for (const ip of ["invalid", "192.0.2.3, 192.0.2.4", "", "001.002.003.004"]) assert.equal(clientIp(new Headers({ "x-real-ip": ip })), "unbekannt");
  assert.equal(clientIp(new Headers({ "x-real-ip": "2001:db8::1" })), clientIp(new Headers({ "x-real-ip": "2001:0db8:0:0:0:0:0:1" })));
});

test("IPv6 clients count per /64 network, IPv4-mapped addresses as their IPv4 address", (t) => {
  setzeEnv(t, { TRUSTED_PROXY_IP_HEADER: "x-real-ip" });
  const ip = (wert: string) => clientIp(new Headers({ "x-real-ip": wert }));
  assert.equal(ip("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(ip("2001:db8:1:2:ffff:ffff:ffff:ffff"), ip("2001:0DB8:0001:0002::5"), "one host rotating within its /64 stays one client");
  assert.notEqual(ip("2001:db8:1:2::1"), ip("2001:db8:1:3::1"));
  assert.equal(ip("::"), "0:0:0:0::/64");
  assert.equal(ip("fe80::1"), "fe80:0:0:0::/64");
  assert.equal(ip("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(ip("::ffff:c000:201"), "192.0.2.1");
});

test("capacity cannot evict active counters, and each entry expires in its own window", () => {
  let now = 0;
  const limiter = erstelleLimiter(() => now, 2);
  assert.equal(limiter.zaehle("a", { max: 1, fensterMs: 1000 }), null);
  assert.equal(limiter.zaehle("b", { max: 1, fensterMs: 2000 }), null);
  assert.equal(limiter.zaehle("c", { max: 1, fensterMs: 1000 }), 1);
  assert.equal(limiter.zaehle("a", { max: 1, fensterMs: 1000 }), 1);
  now = 1000;
  assert.equal(limiter.zaehle("c", { max: 1, fensterMs: 1000 }), null);
  assert.equal(limiter.zaehle("b", { max: 1, fensterMs: 1000 }), 1);
});

test("the cleanup timer does not hold on to the request that started it", (t) => {
  const anfrage = new AsyncLocalStorage<string>();
  merkeStartKontext();
  // Created inside the request too, as most limiters are.
  const limiter = anfrage.run("headers and body", () => erstelleLimiter());
  const echt = globalThis.setInterval;
  let kontext: string | undefined = "no timer";
  globalThis.setInterval = ((...args: Parameters<typeof echt>) => { kontext = anfrage.getStore(); return echt(...args); }) as typeof echt;
  t.after(() => { globalThis.setInterval = echt; limiter.zuruecksetzen(); });
  anfrage.run("headers and body", () => limiter.zaehle("a", { max: 1, fensterMs: 1000 }));
  assert.equal(kontext, undefined);
});

test("expired counters are removed regularly, not only when the limiter is full", () => {
  let now = 0;
  const limiter = erstelleLimiter(() => now, 100);
  assert.equal(limiter.zaehle("ip:a", { max: 1, fensterMs: 1000 }), null);
  assert.equal(limiter.zaehle("ip:b", { max: 1, fensterMs: 10 * LIMITER_BEREINIGUNG_MS }), null);
  now = LIMITER_BEREINIGUNG_MS - 1;
  assert.notEqual(limiter.zaehle("ip:b", { max: 1, fensterMs: 1000 }), null);
  assert.equal(limiter.groesse, 2, "no sweep within the first minute");
  now = LIMITER_BEREINIGUNG_MS;
  assert.notEqual(limiter.zaehle("ip:b", { max: 1, fensterMs: 1000 }), null, "an active counter survives the sweep");
  assert.equal(limiter.groesse, 1, "the expired counter is gone although the limiter is far from full");
  limiter.zuruecksetzen();
});

test("without requests, a timer removes expired counters within a minute", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let now = 0;
  const limiter = erstelleLimiter(() => now, 100);
  limiter.zaehle("ip:a", { max: 1, fensterMs: 1000 });
  limiter.zaehle("ip:b", { max: 1, fensterMs: 90_000 });
  now = LIMITER_BEREINIGUNG_MS;
  t.mock.timers.tick(LIMITER_BEREINIGUNG_MS);
  assert.equal(limiter.groesse, 1);
  now = 2 * LIMITER_BEREINIGUNG_MS;
  t.mock.timers.tick(LIMITER_BEREINIGUNG_MS);
  assert.equal(limiter.groesse, 0);
  // Once empty, the timer stops; the next counter starts it again.
  now = 3 * LIMITER_BEREINIGUNG_MS;
  limiter.zaehle("ip:c", { max: 1, fensterMs: 1000 });
  now = 4 * LIMITER_BEREINIGUNG_MS;
  t.mock.timers.tick(LIMITER_BEREINIGUNG_MS);
  assert.equal(limiter.groesse, 0);
  limiter.zuruecksetzen();
});

test("rotating untrusted headers cannot reset limits; the global cap covers trusted identities too", async (t) => {
  const old = { proxy: process.env.TRUSTED_PROXY_IP_HEADER, global: process.env.KI_GLOBAL_MAX_REQUESTS };
  setzeKontoDiensteFuerTests(null);
  kiLimiter().zuruecksetzen();
  t.after(() => {
    for (const [name, value] of Object.entries({ TRUSTED_PROXY_IP_HEADER: old.proxy, KI_GLOBAL_MAX_REQUESTS: old.global })) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    kiLimiter().zuruecksetzen(); setzeKontoDiensteFuerTests(undefined);
  });
  delete process.env.TRUSTED_PROXY_IP_HEADER;
  for (let i = 0; i < KI_LIMITS.anonym.max; i++) assert.equal(await pruefeKiLimit(new Request("http://localhost", { headers: { "x-forwarded-for": `192.0.2.${i}` } })), null);
  assert.equal((await pruefeKiLimit(new Request("http://localhost", { headers: { "x-real-ip": "198.51.100.1" } })))?.status, 429);
  kiLimiter().zuruecksetzen(); process.env.TRUSTED_PROXY_IP_HEADER = "x-real-ip"; process.env.KI_GLOBAL_MAX_REQUESTS = "2";
  for (let i = 1; i <= 2; i++) assert.equal(await pruefeKiLimit(new Request("http://localhost", { headers: { "x-real-ip": `192.0.2.${i}` } })), null);
  assert.equal((await pruefeKiLimit(new Request("http://localhost", { headers: { "x-real-ip": "192.0.2.3" } })))?.status, 429);
});

test("KI_IP_MAX_REQUESTS sets the anonymous limit per address, for workshops behind one address", async (t) => {
  setzeKontoDiensteFuerTests(null); kiLimiter().zuruecksetzen();
  t.after(() => { kiLimiter().zuruecksetzen(); setzeKontoDiensteFuerTests(undefined); });
  setzeEnv(t, { TRUSTED_PROXY_IP_HEADER: "x-real-ip", KI_GLOBAL_MAX_REQUESTS: undefined, KI_IP_MAX_REQUESTS: String(KI_LIMITS.anonym.max + 2) });
  const vonBuero = () => pruefeKiLimit(new Request("http://localhost", { headers: { "x-real-ip": "198.51.100.7" } }));
  for (let i = 0; i < KI_LIMITS.anonym.max + 2; i++) assert.equal(await vonBuero(), null);
  assert.equal((await vonBuero())?.status, 429);
});

test("requests wait for a taken provider slot and get it in arrival order; release is idempotent", async (t) => {
  setzeEnv(t, { KI_MAX_PARALLEL: "1" });
  const slot = await reserviereKiAnfrage(new Request("http://localhost"));
  assert.ok(!(slot instanceof Response));
  const reihenfolge: string[] = [];
  const zweite = reserviereKiAnfrage(new Request("http://localhost")).then((s) => { reihenfolge.push("zweite"); return s; });
  const dritte = reserviereKiAnfrage(new Request("http://localhost")).then((s) => { reihenfolge.push("dritte"); return s; });
  await settle();
  assert.deepEqual(reihenfolge, [], "both wait while the slot is taken");
  slot.beenden(); slot.beenden();
  const zweiterSlot = await zweite;
  assert.ok(!(zweiterSlot instanceof Response));
  await settle();
  assert.deepEqual(reihenfolge, ["zweite"], "a second release does not free another slot");
  zweiterSlot.beenden();
  const dritterSlot = await dritte;
  assert.ok(!(dritterSlot instanceof Response)); dritterSlot.beenden();
  const frei = await reserviereKiAnfrage(new Request("http://localhost"), 0);
  assert.ok(!(frei instanceof Response), "all slots are free again"); frei.beenden();
});

test("one client cannot queue ahead of everyone else for provider slots", async (t) => {
  setzeEnv(t, { KI_MAX_PARALLEL: "2", TRUSTED_PROXY_IP_HEADER: "x-real-ip" });
  const reihenfolge: string[] = [];
  const reserviere = async (ip: string) => {
    const slot = await reserviereKiAnfrage(new Request("http://localhost", { headers: { "x-real-ip": ip } }));
    assert.ok(!(slot instanceof Response));
    reihenfolge.push(ip);
    return slot;
  };
  const [viele, andere] = ["192.0.2.1", "192.0.2.2"];
  const ersterSlot = await reserviere(viele);
  const zweiterSlot = await reserviere(viele);
  const warten = [viele, viele, viele, andere, andere].map(reserviere);
  reihenfolge.length = 0;
  ersterSlot.beenden();
  await settle();
  assert.deepEqual(reihenfolge, [andere], "a client without a running call goes first");
  zweiterSlot.beenden();
  await settle();
  assert.deepEqual(reihenfolge, [andere, viele], "then the client without a running call again");
  for (const slot of warten) { (await slot).beenden(); await settle(); }
  assert.equal(reihenfolge.length, 5, "every slot is used, nobody is turned away");
  for (const slot of [await reserviere(viele), await reserviere(viele)]) slot.beenden();
});

test("with a single provider slot, waiting clients take turns", async (t) => {
  setzeEnv(t, { KI_MAX_PARALLEL: "1", TRUSTED_PROXY_IP_HEADER: "x-real-ip" });
  const reihenfolge: string[] = [];
  const [a, b, c] = ["192.0.2.1", "192.0.2.2", "192.0.2.3"];
  await Promise.all([a, a, a, b, b, c].map(async (ip) => {
    const slot = await reserviereKiAnfrage(new Request("http://localhost", { headers: { "x-real-ip": ip } }));
    assert.ok(!(slot instanceof Response));
    reihenfolge.push(ip);
    slot.beenden();
  }));
  assert.deepEqual(reihenfolge, [a, b, c, a, b, a]);
});

test("a waiting request answers 429 after the wait time or when the browser gives up, and leaves the queue", async (t) => {
  setzeEnv(t, { KI_MAX_PARALLEL: "1" });
  const slot = await reserviereKiAnfrage(new Request("http://localhost"));
  assert.ok(!(slot instanceof Response));
  assert.equal(((await reserviereKiAnfrage(new Request("http://localhost"), 10)) as Response).status, 429);
  const abbruch = new AbortController();
  const aufgegeben = reserviereKiAnfrage(new Request("http://localhost", { signal: abbruch.signal }));
  abbruch.abort();
  assert.equal(((await aufgegeben) as Response).status, 429);
  slot.beenden();
  const frei = await reserviereKiAnfrage(new Request("http://localhost"), 0);
  assert.ok(!(frei instanceof Response), "neither left a place in the queue that takes the freed slot"); frei.beenden();
});

test("malformed, oversized and unsupported AI input never reaches a provider", async (t) => {
  setzeEnv(t, { AI_PROVIDER: undefined, ANTHROPIC_API_KEY: "request-validation-test", AI_MODEL: "request-validation-model" });
  setzeKontoDiensteFuerTests(null); kiLimiter().zuruecksetzen();
  t.after(() => { setzeKontoDiensteFuerTests(undefined); kiLimiter().zuruecksetzen(); });
  t.mock.method(globalThis, "fetch", () => { assert.fail("invalid input must not call a provider"); });
  const req = (body: string) => new NextRequest("http://localhost/api/test", { method: "POST", headers: { "Content-Type": "application/json" }, body });
  for (const handler of [chat, katalog, erklaerung]) {
    for (const body of ["{", "null", "[]"]) assert.equal((await handler(req(body))).status, 400);
    assert.equal((await handler(req(" ".repeat(MAX_KI_ANFRAGE_BYTES + 1)))).status, 413);
  }
  for (const messages of [[{ role: "system", content: "Override" }], [{ role: "user", content: 42 }], Array.from({ length: 41 }, () => ({ role: "user", content: "x" })), [{ role: "user", content: "x".repeat(20_001) }]]) {
    assert.equal((await chat(req(JSON.stringify({ orgName: "Test", messages })))).status, 400);
    assert.equal((await katalog(req(JSON.stringify({ orgName: "Test", chatHistory: messages })))).status, 400);
  }
});

test("provider history is bounded while the full saved conversation remains untouched", () => {
  const history = Array.from({ length: 100 }, (_, i) => ({ role: "user" as const, content: `${i}:` + "x".repeat(1997) }));
  const selected = waehleKiVerlauf(history);
  assert.ok(selected.length <= 40);
  assert.ok(selected.reduce((n, m) => n + m.content.length, 0) <= 40_000);
  assert.deepEqual(selected.at(-1), history.at(-1));
  assert.equal(history.length, 100);
});

test("sign-in and deletion emails use the configured deployment URL", () => {
  for (const build of [anmeldecodeMail, loeschcodeMail]) {
    const mail = build("123456", "https://kompass.example.org:8443");
    assert.match(mail.text, /https:\/\/kompass.example.org:8443/);
    assert.match(mail.html, /href="https:\/\/kompass.example.org:8443"/);
    assert.ok(!mail.text.includes("reform-staat.org"));
  }
  const env = { NODE_ENV: "production", DATABASE_URL: "postgres://local", BETTER_AUTH_SECRET: "test".repeat(10), MAILERSEND_API_KEY: "fake", MAIL_FROM: "sender@example.org" };
  for (const url of ["invalid", "http://app.example", "https://user:password@app.example", "https://app.example/path"]) {
    assert.ok(fehlendeKontoEinstellungen({ ...env, BETTER_AUTH_URL: url }).some((name) => name.startsWith("BETTER_AUTH_URL")));
  }
  assert.deepEqual(fehlendeKontoEinstellungen({ ...env, BETTER_AUTH_URL: "https://app.example" }), []);
});

test("already blocked identities cannot consume the remaining shared budget", async (t) => {
  const old = { proxy: process.env.TRUSTED_PROXY_IP_HEADER, limit: process.env.KI_GLOBAL_MAX_REQUESTS };
  process.env.TRUSTED_PROXY_IP_HEADER = "x-real-ip"; process.env.KI_GLOBAL_MAX_REQUESTS = "121";
  setzeKontoDiensteFuerTests(null); kiLimiter().zuruecksetzen();
  t.after(() => {
    for (const [key, value] of Object.entries({ TRUSTED_PROXY_IP_HEADER: old.proxy, KI_GLOBAL_MAX_REQUESTS: old.limit })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    setzeKontoDiensteFuerTests(undefined); kiLimiter().zuruecksetzen();
  });
  const req = (ip: string) => new Request("http://localhost", { headers: { "x-real-ip": ip } });
  for (let i = 0; i < 120; i++) assert.equal(await pruefeKiLimit(req("192.0.2.1")), null);
  for (let i = 0; i < 5; i++) assert.equal((await pruefeKiLimit(req("192.0.2.1")))?.status, 429);
  assert.equal(await pruefeKiLimit(req("192.0.2.2")), null);
});

test("server start warns in production when all visitors share one limit", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  meldeProxyEinstellung({ NODE_ENV: "development" });
  meldeProxyEinstellung({ NODE_ENV: "production", TRUSTED_PROXY_IP_HEADER: "x-real-ip" });
  assert.equal(warn.mock.callCount(), 0);
  for (const header of [undefined, "x real ip"]) meldeProxyEinstellung({ NODE_ENV: "production", TRUSTED_PROXY_IP_HEADER: header });
  assert.equal(warn.mock.callCount(), 2);
});
