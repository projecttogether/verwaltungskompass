#!/usr/bin/env node
// Load test: simulated users go through the questionnaire results, the advice chat and the
// action catalogue at the same time, with the requests the browser sends. Every AI request
// reaches the configured provider and costs money. See docs/deployment.md#load-test.
//
//   node scripts/lasttest.mjs <url> [--anbieter mistral] [--nutzer 40] [--ueber 0] [--pause 5] [--cookie "<Cookie header>"]
//
// --anbieter  provider ID, required when using provider-specific models
// --nutzer  simulated users (default 40)
// --ueber   seconds over which the users start (default 0: all at once)
// --pause   seconds a user reads between steps (default 5)
// --cookie  Cookie header of a signed-in member, sent by every user (member limits apply)

const KATEGORIEN = ["strategie", "fuehrung", "personal", "digitalisierung", "kooperation"];
const FRAGEN = Array.from({ length: 15 }, (_, i) => `f${i + 1}`);

function optionen(argv) {
  const [url, ...rest] = argv;
  if (!url || url.startsWith("--")) throw new Error("Usage: node scripts/lasttest.mjs <url> [--anbieter mistral] [--nutzer 40] [--ueber 0] [--pause 5] [--cookie \"…\"]");
  const werte = { nutzer: 40, ueber: 0, pause: 5, cookie: "", anbieter: "" };
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i].replace(/^--/, "");
    if (!(name in werte) || rest[i + 1] === undefined) throw new Error(`Unknown or incomplete option: ${rest[i]}`);
    werte[name] = name === "cookie" || name === "anbieter" ? rest[i + 1] : Number(rest[i + 1]);
  }
  return { basis: url.replace(/\/$/, ""), ...werte };
}

const { basis, nutzer, ueber, pause, cookie, anbieter } = optionen(process.argv.slice(2));
const messungen = [];
const warte = (sekunden) => new Promise((resolve) => setTimeout(resolve, sekunden * 1000));

/** One request; records step, status and the time until the whole body arrived. */
async function anfrage(schritt, pfad, body) {
  const start = performance.now();
  let status = 0;
  let text = "";
  try {
    const res = await fetch(`${basis}${pfad}`, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body && anbieter ? { "X-KI-Anbieter": anbieter } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(300_000),
    });
    status = res.status;
    text = await res.text();
  } catch {
    status = 0; // network error or timeout
  }
  messungen.push({ schritt, status, ms: performance.now() - start });
  if (status !== 200) throw new Error(`${schritt}: HTTP ${status}`);
  return text;
}

/** Waits for every request of a batch, as the browser does, then fails on the first error. */
async function alle(anfragen) {
  const ergebnisse = await Promise.allSettled(anfragen);
  const fehler = ergebnisse.find((e) => e.status === "rejected");
  if (fehler) throw fehler.reason;
  return ergebnisse.map((e) => e.value);
}

/** The browser keeps replies without the catalogue marker. */
const ohneMarker = (text) => text.replaceAll("[KATALOG_AKTUALISIEREN]", "").trim();

async function nutzerLauf(nummer) {
  const antworten = Object.fromEntries(FRAGEN.map((id, i) => [id, (nummer + i) % 5]));
  const kontext = { orgName: "Musterstadt", orgTyp: "Kommune", funktion: "Amtsleitung", positionFachbereich: "Personal", ebene: "gesamtverwaltung" };
  const assessment = { antworten, ebene: kontext.ebene };

  await anfrage("page /", "/");
  await anfrage("page /check", "/check");
  await warte(pause);
  // The results page asks for one explanation per answered category at once.
  await alle(KATEGORIEN.map((kategorie) => anfrage("erklaerung", "/api/erklaerung", { ...kontext, antworten, kategorie })));
  await warte(pause);
  // Starting the advice requests the first catalogue (before any message) and the first chat reply together.
  const einstieg = { role: "user", content: "Ich bin Amtsleitung im Bereich Personal. Meine Kommune: Musterstadt. Ich bewerte die Ebene: Gesamtverwaltung. Ich möchte jetzt mit der Beratung starten." };
  const [katalogText, antwort] = await alle([
    anfrage("katalog", "/api/katalog", { ...kontext, assessment, chatHistory: [], bisherigerKatalog: null, nurAktualisieren: false }),
    anfrage("chat", "/api/chat", { ...kontext, assessment, messages: [einstieg] }),
  ]);
  await warte(pause);
  const verlauf = [einstieg, { role: "assistant", content: ohneMarker(antwort) }, { role: "user", content: "Was wäre ein erster Schritt, den ich in diesem Monat selbst anstoßen kann?" }];
  const folgeAntwort = await anfrage("chat follow-up", "/api/chat", { ...kontext, assessment, messages: verlauf });
  await anfrage("katalog update", "/api/katalog", {
    ...kontext, assessment, chatHistory: [...verlauf, { role: "assistant", content: ohneMarker(folgeAntwort) }], bisherigerKatalog: JSON.parse(katalogText), nurAktualisieren: true,
  });
}

function perzentil(sortiert, p) {
  return sortiert.length === 0 ? 0 : sortiert[Math.min(sortiert.length - 1, Math.ceil((p / 100) * sortiert.length) - 1)];
}

const start = performance.now();
console.log(`${nutzer} users against ${basis}, starting over ${ueber} s, ${pause} s between steps${cookie ? ", signed in" : ""}.`);
const ergebnisse = await Promise.allSettled(Array.from({ length: nutzer }, async (_, i) => {
  await warte(nutzer > 1 ? (ueber * i) / (nutzer - 1) : 0);
  return nutzerLauf(i);
}));

const zeilen = [];
for (const schritt of [...new Set(messungen.map((m) => m.schritt))]) {
  const eigene = messungen.filter((m) => m.schritt === schritt);
  const ms = eigene.map((m) => m.ms).sort((a, b) => a - b);
  const zaehle = (bedingung) => eigene.filter((m) => bedingung(m.status)).length;
  zeilen.push({
    step: schritt, requests: eigene.length, ok: zaehle((s) => s === 200), "HTTP 429": zaehle((s) => s === 429),
    "5xx": zaehle((s) => s >= 500), other: zaehle((s) => s !== 200 && s !== 429 && s < 500),
    "p50 s": +(perzentil(ms, 50) / 1000).toFixed(1), "p95 s": +(perzentil(ms, 95) / 1000).toFixed(1), "max s": +(ms.at(-1) / 1000).toFixed(1),
  });
}
console.table(zeilen);
const fehler = ergebnisse.filter((e) => e.status === "rejected");
console.log(`${nutzer - fehler.length} of ${nutzer} users finished without errors in ${((performance.now() - start) / 1000).toFixed(0)} s.`);
for (const [grund, liste] of Object.entries(Object.groupBy(fehler, (e) => String(e.reason?.message ?? e.reason)))) console.log(`  ${liste.length}× ${grund}`);
process.exitCode = fehler.length > 0 ? 1 : 0;
