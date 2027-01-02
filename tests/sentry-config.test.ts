import test from "node:test";
import assert from "node:assert/strict";
import * as Sentry from "@sentry/nextjs";
import type { ErrorEvent } from "@sentry/nextjs";
import { onRequestError } from "../src/instrumentation";
import { setzeEnv } from "./fixtures";
import { bereinigeFehlertext, meldeKonsolenfehler, sentryAktiv, sentryOptionen } from "../src/lib/sentry-config";

test("error reports stay off without SENTRY_DSN", () => {
  assert.equal(sentryAktiv({}), false);
  assert.equal(sentryAktiv({ SENTRY_DSN: " " }), false);
  assert.equal(sentryAktiv({ SENTRY_DSN: "https://schluessel@sentry.example/1" }), true);
});

test("reports collect nothing that identifies visitors or holds their answers", () => {
  const optionen = sentryOptionen();
  assert.deepEqual(optionen.dataCollection, {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    stackFrameVariables: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    queues: false,
  });
  assert.equal(optionen.beforeBreadcrumb?.({ category: "console", message: "Konto-Anfrage fehlgeschlagen" }), null);
  assert.deepEqual(optionen.beforeBreadcrumb?.({ category: "http" }), { category: "http" });
});

test("console.error calls are reported with their text, except Next.js's log of request errors", () => {
  const ausgaben: unknown[][] = [];
  const konsole = { error: (...argumente: unknown[]) => { ausgaben.push(argumente); } };
  const ausnahmen: [unknown, unknown][] = [];
  meldeKonsolenfehler({
    captureException: (fehler, kontext) => { ausnahmen.push([fehler, kontext]); return "id"; },
  }, konsole);

  const fehler = new Error("Failed query: select 1");
  konsole.error("Konto-Anfrage fehlgeschlagen:", fehler);
  konsole.error("⨯", new Error("onRequestError meldet diesen Fehler"));
  konsole.error("\u001b[31m\u001b[1m⨯\u001b[22m\u001b[39m", new Error("auch farbig"));
  function warneVorLangsamerMigration() {
    konsole.error("Datenbankmigration nach 15 Sekunden nicht abgeschlossen;", { versuch: 1 }, "migriert weiter.");
  }
  warneVorLangsamerMigration();

  assert.equal(ausgaben.length, 4, "every call still reaches the log");
  assert.equal(ausnahmen.length, 2);
  assert.deepEqual(ausnahmen[0], [fehler, { level: "error", extra: { arguments: ["Konto-Anfrage fehlgeschlagen:"] } }]);
  // Sentry titles a plain message by the function that logged it ("konsole.error"), so a call
  // without an error object goes as one named after console.error, carrying the call's text.
  const [meldung, kontext] = ausnahmen[1];
  assert.ok(meldung instanceof Error);
  assert.equal(meldung.name, "console.error");
  assert.equal(meldung.message, "Datenbankmigration nach 15 Sekunden nicht abgeschlossen; migriert weiter.");
  assert.match(meldung.stack ?? "", /^console\.error: Datenbankmigration[^\n]*\n\s+at warneVorLangsamerMigration /, "the stack starts at the caller");
  assert.deepEqual(kontext, {
    level: "error",
    extra: { arguments: ["Datenbankmigration nach 15 Sekunden nicht abgeschlossen;", "migriert weiter."] },
  });
});

test("error texts lose SQL parameters and e-mail addresses", () => {
  assert.equal(
    bereinigeFehlertext('Failed query: select * from "user" where "email" = $1\nparams: anna@beispiel.de'),
    "Failed query (details removed)",
  );
  assert.equal(bereinigeFehlertext("Konto-Anfrage fehlgeschlagen: Failed query: delete …"), "Konto-Anfrage fehlgeschlagen: Failed query (details removed)");
  assert.equal(bereinigeFehlertext("Mail an anna.muster@amt.example.de abgelehnt"), "Mail an [E-Mail] abgelehnt");
  assert.equal(bereinigeFehlertext("Ratsinformationssystem nicht erreichbar"), "Ratsinformationssystem nicht erreichbar");
});

test("reports are cleaned before sending, and cancelled AI requests are not reported", () => {
  const beforeSend = sentryOptionen().beforeSend!;
  const datenbankfehler = new Error("Failed query: select 1\nparams: anna@beispiel.de");
  const event = {
    type: undefined,
    message: "Datenbankfehler für anna@beispiel.de",
    exception: { values: [{ type: "error", value: 'invalid input syntax for type json: "Haushaltsentwurf"' }, { type: "Error", value: datenbankfehler.message }] },
    extra: { arguments: ["Konto-Anfrage fehlgeschlagen:", { query: "select 1", params: ["anna@beispiel.de"] }] },
  } satisfies ErrorEvent;
  const gesendet = beforeSend(event, { originalException: datenbankfehler }) as ErrorEvent;
  assert.equal(gesendet.message, "Datenbankfehler für [E-Mail]");
  assert.deepEqual(gesendet.exception?.values?.map((a) => a.value), ["invalid input syntax for type json", "Failed query (details removed)"]);
  assert.deepEqual(gesendet.extra?.arguments, ["Konto-Anfrage fehlgeschlagen:"]);

  const abbrueche = [
    Object.assign(new Error("This operation was aborted"), { name: "AbortError" }),
    new Error("Request was aborted."),
    new Error("OpenAI-Anfrage abgebrochen"),
    new Error("Mistral-Anfrage abgebrochen"),
  ];
  for (const abbruch of abbrueche) {
    assert.equal(beforeSend({ type: undefined, message: abbruch.message }, { originalException: abbruch }), null, abbruch.message);
  }
  const anbieterfehler = new Error("OpenAI-Stream ohne Abschluss beendet");
  assert.notEqual(beforeSend({ type: undefined }, { originalException: anbieterfehler }), null);
});

test("a sent report holds neither query values nor invitation links", async (t) => {
  setzeEnv(t, { SENTRY_DSN: "https://schluessel@sentry.example/1" });
  const gesendet: string[] = [];
  Sentry.init({
    ...sentryOptionen(), dsn: process.env.SENTRY_DSN, tracesSampleRate: 1,
    transport: () => ({ send: async (umschlag: unknown) => { gesendet.push(JSON.stringify(umschlag)); return {}; }, flush: async () => true }),
  });
  t.after(() => Sentry.close());
  const abfragefehler = () => {
    // A line of the conversation that looks like a line of a call stack.
    const text = "Notiz\n    at Haushaltsentwurf (Musterstadt.ts:1:2)\n Ende";
    const fehler = new Error(`Failed query: insert into "bewertung" values ($1)\nparams: ${text}`, { cause: new Error(`invalid input syntax for type json: "${text}"`) });
    return fehler;
  };
  const konsole = { error() {} };
  meldeKonsolenfehler(Sentry, konsole);
  (konsole.error as (...argumente: unknown[]) => void)("Konto-Anfrage fehlgeschlagen:", abfragefehler());
  // Next.js names the trace of a page that fails after its address.
  const adresse = { name: "GET /konto/einladung/geheimer-link", attributes: { "sentry.source": "route", "url.full": "https://kompass.example/anmelden?weiter=%2Fkonto%2Feinladung%2Fgeheimer-link&x=1" } };
  await Sentry.startSpan(adresse, () => onRequestError(abfragefehler(), { path: "/konto/einladung/geheimer-link?x=1", method: "GET", headers: {} },
    { routerKind: "App Router", routePath: "/konto/einladung/[id]", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined }));
  await Sentry.flush(2000);

  const pakete = gesendet.map((e) => JSON.parse(e) as [object, [{ type: string }, ErrorEvent][]]);
  assert.ok(pakete.some(([, teile]) => teile.some(([{ type }]) => type === "span")), "the trace arrives");
  assert.match(JSON.stringify(pakete.map(([kopf]) => kopf)), /"transaction":"GET \/konto\/einladung\/\[id\]"/);
  const berichte = pakete.flatMap(([, teile]) => teile).map(([, teil]) => teil).filter((teil) => teil.exception);
  // Sentry adds the code around each call, here this test with its made-up text.
  for (const frame of berichte.flatMap((b) => b.exception!.values!).flatMap((a) => a.stacktrace?.frames ?? [])) {
    delete frame.pre_context; delete frame.context_line; delete frame.post_context;
  }
  assert.doesNotMatch(JSON.stringify(pakete), /Haushaltsentwurf|Musterstadt|geheimer-link/);
  assert.equal(berichte.length, 2);
  for (const { exception } of berichte) {
    assert.deepEqual(exception?.values?.map((a) => a.value), ["invalid input syntax for type json", "Failed query (details removed)"]);
    assert.match(JSON.stringify(exception), /sentry-config\.test/, "the place in the code stays");
  }
  assert.equal(berichte[1].contexts?.nextjs?.request_path, "/konto/einladung/[id]");
});
