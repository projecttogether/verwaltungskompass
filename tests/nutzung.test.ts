import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../src/app/api/nutzung/route";
import { nutzung, session } from "../src/lib/db/schema";
import { setzeKontoDiensteFuerTests } from "../src/lib/konto-dienste";
import { ergebnisEreignis } from "../src/lib/nutzung";
import { leseNutzung } from "../src/lib/nutzungsstatistik";
import { anmelden, anfrage, testKonten } from "./konto-fixtures";

const sende = (body: unknown, cookie?: string) => POST(anfrage("/api/nutzung", { body, cookie }));

test("only coarse completion times leave the page, including a separate unknown duration on resume", () => {
  assert.deepEqual([0, 4.99, 5, 15, 30, 120].map((m) => ergebnisEreignis(m * 60_000)), [
    "ergebnis:unter5", "ergebnis:unter5", "ergebnis:5bis15", "ergebnis:15bis30", "ergebnis:ab30", "ergebnis:ab30",
  ]);
  assert.equal(ergebnisEreignis(null), "ergebnis:unbekannt");
});

test("only daily counters are stored, with the sign-in state from Better Auth and no session refresh", async (t) => {
  let zeit = new Date("2026-03-28T22:59:00Z");
  const { dienste, mails, schliessen } = await testKonten({ jetzt: () => zeit });
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "mitglied@example.org");
  const vorher = await dienste.db.select().from(session);
  const antworten = await Promise.all([
    ...Array.from({ length: 8 }, () => sende("start")),
    sende("start", cookie), sende("anmeldung", cookie), sende("anmeldung"),
    POST(anfrage("/api/nutzung", { body: "start", cookie: "better-auth.session_token=falsch",
      headers: { "user-agent": "Testbrowser", "x-forwarded-for": "192.0.2.1" } })),
  ]);
  for (const res of antworten) {
    assert.equal(res.status, 204);
    assert.equal(res.headers.has("set-cookie"), false);
  }
  assert.deepEqual(await dienste.db.select().from(session), vorher);
  assert.deepEqual(await dienste.db.select().from(nutzung).orderBy(nutzung.ereignis, nutzung.angemeldet), [
    { tag: "2026-03-28", ereignis: "anmeldung", angemeldet: true, anzahl: 1 },
    { tag: "2026-03-28", ereignis: "start", angemeldet: false, anzahl: 9 },
    { tag: "2026-03-28", ereignis: "start", angemeldet: true, anzahl: 1 },
  ]);

  zeit = new Date("2026-03-28T23:00:00Z");
  await sende("/check", cookie);
  await sende("/");
  for (const name of ["start", "kontext", "frage:1", "frage:15", "ergebnis:5bis15", "beratung", "katalog", "export"]) await sende(name);
  zeit = new Date("2026-03-29T22:00:00Z");
  await sende("ergebnis:unbekannt", cookie);
  const daten = await leseNutzung(dienste.db, zeit, "ergebnis");
  assert.deepEqual(daten.verlauf.slice(-3), [
    { name: "2026-03-28", anonym: 0, angemeldet: 0, gesamt: 0 },
    { name: "2026-03-29", anonym: 1, angemeldet: 0, gesamt: 1 },
    { name: "2026-03-30", anonym: 0, angemeldet: 1, gesamt: 1 },
  ]);
  assert.equal(daten.starts, 11);
  assert.equal(daten.auswertungen, 2);
  assert.deepEqual(daten.schritte.map((z) => z.gesamt), [11, 1, 1, ...Array(13).fill(0), 1, 2, 1, 1, 1, 1]);
  assert.deepEqual(daten.dauer.map((z) => z.gesamt), [0, 1, 0, 0, 1]);
  const spaeter = await leseNutzung(dienste.db, new Date("2026-04-11T12:00Z"), "constructor");
  assert.equal(spaeter.starts, 1);
  assert.equal(spaeter.verlauf.length, 14);
  assert.deepEqual(spaeter.verlauf[0], { name: "2026-03-29", anonym: 1, angemeldet: 1, gesamt: 2 });
  assert.equal(spaeter.aufrufe.gesamt, 2);
});

test("disabled accounts and database failures silently drop events", async (t) => {
  setzeKontoDiensteFuerTests(null);
  t.after(() => setzeKontoDiensteFuerTests(undefined));
  assert.equal((await sende("start")).status, 204);
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "offline@example.org");
  const log = t.mock.method(console, "error", () => {});
  const insert = t.mock.method(dienste.db, "insert", () => { throw new Error("offline"); });
  assert.equal((await sende("start")).status, 204);
  t.mock.method(dienste.db, "select", () => { throw new Error("Failed query: session data"); });
  assert.equal((await sende("start", cookie)).status, 204);
  assert.equal(insert.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 0, "the session lookup must not log query parameters");
});

test("foreign origins, arbitrary input, excessive bodies and floods cannot reach the database", async (t) => {
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const cookie = await anmelden(dienste, mails, "test@example.org");
  const auth = t.mock.method((await dienste.auth.$context).internalAdapter, "findSession");
  for (const origin of [null, "https://fremd.example"]) {
    assert.equal((await POST(anfrage("/api/nutzung", { body: "start", origin }))).status, 403);
  }
  for (const body of [null, 1, ["start"], { ereignis: "start", angemeldet: true }, "/admin", "/check?id=4",
    "frage:0", "frage:16", "frage:01", "ergebnis:123", "ergebnis", "seiten", "constructor", "__proto__", "test@example.org"]) {
    assert.equal((await sende(body, cookie)).status, 204);
  }
  assert.equal((await sende("x".repeat(65))).status, 413);
  for (let i = 0; i < 1200; i++) {
    if ((await sende("unbekannt")).status === 429) break;
  }
  const res = await sende("start", cookie);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) > 0);
  assert.equal(auth.mock.callCount(), 0);
  assert.deepEqual(await dienste.db.select().from(nutzung), []);
});
