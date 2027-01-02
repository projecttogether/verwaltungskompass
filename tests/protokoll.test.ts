import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { register } from "../src/instrumentation";
import { POST as anmeldung } from "../src/app/api/auth/[...all]/route";
import { POST as erstelle } from "../src/app/api/bewertungen/route";
import { pruefeKiLimit } from "../src/lib/ki-limit";
import { ohneAbfragewerte } from "../src/lib/protokoll";
import { anfrage, anmelden, beispielStand, testKonten } from "./konto-fixtures";
import { setzeEnv } from "./fixtures";

test("failed database queries never log conversations, addresses or session tokens", async (t) => {
  const { dienste, mails, schliessen } = await testKonten();
  t.after(schliessen);
  const email = "anna@example.org";
  const cookie = await anmelden(dienste, mails, email);
  const token = decodeURIComponent(cookie.split("session_token=")[1]).split(".")[0];

  const ausgaben = (["error", "warn", "info"] as const).map((art) => t.mock.method(console, art, () => {}));
  const protokoll = () => inspect(ausgaben.flatMap((m) => m.mock.calls.flatMap((c) => c.arguments)), { depth: 10, showHidden: true });
  // The server start installs the protection, without accounts or AI in the environment.
  const { error, warn } = console;
  t.after(() => { console.error = error; console.warn = warn; });
  setzeEnv(t, { NEXT_RUNTIME: "nodejs", SENTRY_DSN: undefined, DATABASE_URL: undefined });
  await register();

  // Postgres refuses this character in JSON and quotes the text around it.
  const nachrichten = [{ role: "assistant" as const, content: "Haushaltsentwurf\n    at Musterstadt \0 Ende" }];
  assert.equal((await erstelle(anfrage("/api/bewertungen", { cookie, body: { stand: beispielStand({ nachrichten }) } }))).status, 500);
  assert.match(protokoll(), /Konto-Anfrage fehlgeschlagen:/);
  assert.match(protokoll(), /insert into "bewertung"/, "the statement stays, for finding the cause");
  assert.match(protokoll(), /unsupported Unicode escape sequence \(22P05\)/);
  assert.match(protokoll(), /at .*bewertungen\.ts/, "so does the call stack");
  assert.doesNotMatch(protokoll(), /Haushalt|Musterstadt|Testkommune/);

  await dienste.db.execute(sql`drop table session`);
  await pruefeKiLimit(anfrage("/api/chat", { cookie, body: {} }));
  assert.match(protokoll(), /Sitzung für KI-Limit nicht lesbar/);
  assert.match(protokoll(), /Better Auth/, "Better Auth logs the same failure itself");
  await dienste.db.execute(sql`drop table verification`);
  await anmeldung(anfrage("/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" } })).catch(console.error);
  assert.match(protokoll(), /from "verification"|into "verification"/);
  assert.ok(!protokoll().includes(token), "no session token");
  assert.ok(!protokoll().includes(email), "no address");
});

test("other log arguments stay as they are", () => {
  const fehler = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  for (const wert of [fehler, "Datenbankmigration fehlgeschlagen:", { a: 1 }, undefined]) assert.equal(ohneAbfragewerte(wert), wert);
  assert.equal(ohneAbfragewerte("Fehler: Failed query: select $1\nparams: geheim"), "Fehler: Failed query: select $1");
});
