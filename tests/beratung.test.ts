import test from "node:test";
import assert from "node:assert/strict";
import { createBeratung, teileAntwort, sichtbarerStream, einleitung, fortsetzbareAntwort, sichtbarerText, type BeratungTransport, type BeratungKontext, type ChatAntwort, type Nachricht } from "../src/lib/beratung";
import { materialPasst } from "../src/lib/umsetzung";
import { deferred, katalog, kontext, settle, plan, vorlage } from "./fixtures";
import { MAX_KI_NACHRICHT_ZEICHEN, waehleKiVerlauf } from "../src/lib/ki-verlauf";

const keinMaterial = async () => { throw new Error("Unerwartete Materialanfrage"); };
/** A reply the provider finished. */
const fertig = (text: string): ChatAntwort => ({ text, vollstaendig: true });

function setup(overrides: Partial<BeratungTransport> = {}, enabled = true) {
  const transport: BeratungTransport = { umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async () => fertig("Antwort"), katalog: async () => katalog(), ...overrides };
  const beratung = createBeratung(transport);
  beratung.setKontext(kontext, enabled);
  return beratung;
}

test("automatic refresh includes the question and the committed assistant reply", async () => {
  let history: Nachricht[] = [];
  const beratung = setup({
    chat: async () => fertig("Neue Antwort [KATALOG_AKTUALISIEREN] [KATALOG_AKTUALISIEREN]"),
    katalog: async (_, messages) => { history = messages; return katalog(); },
  });
  await beratung.sendMessage("Neue Frage");
  assert.deepEqual(history.map((m) => m.content), ["Neue Frage", "Neue Antwort"]);
  assert.deepEqual(beratung.getSnapshot().messages, history);
  assert.equal(beratung.getSnapshot().katalogRevision, 1);
});

test("starting requests the first catalogue alongside the introduction and refreshes once after the reply", async () => {
  const reply = deferred<string>();
  let chats = 0;
  const histories: Nachricht[][] = [];
  const beratung = setup({
    chat: () => { chats++; return reply.promise.then(fertig); },
    katalog: async (_, history) => { histories.push(history); return katalog(); },
  });
  beratung.start();
  beratung.start();
  await beratung.refreshKatalog();
  assert.equal(chats, 1);
  assert.equal(histories.length, 1);
  assert.equal(histories[0].length, 0);
  reply.resolve("Einstieg");
  await settle();
  assert.equal(histories.length, 2);
  assert.equal(histories[1].length, 2);
  assert.match(histories[1][0].content, /Amtsleitung im Bereich Personal/);
  beratung.start();
  assert.equal(chats, 1);
});

test("direct advice waits for the conversation, survives reload and uses later answers without another introduction", async () => {
  const direkt = { ...kontext, antworten: {} };
  const meldungen: string[] = [];
  const erklaerungen: string[] = [];
  const kataloge: { ctx: BeratungKontext; verlauf: Nachricht[] }[] = [];
  const alt = deferred<unknown>();
  const chats: BeratungKontext[] = [];
  const b = createBeratung({
    umsetzung: keinMaterial,
    erklaerung: async (_, kat) => { erklaerungen.push(kat); return "Text"; },
    chat: async (ctx) => {
      chats.push(ctx);
      return fertig(chats.length === 1 ? "RÜCKFRAGE: Wo hakt es?\nOPTION_A: Wartezeit\nOPTION_B: Personal" : "Erster Schritt");
    },
    katalog: async (ctx, verlauf) => {
      kataloge.push({ ctx, verlauf });
      return kataloge.length === 1 ? alt.promise : katalog("Mit Antworten");
    },
  }, { melde: (aktion) => meldungen.push(aktion) });
  b.setKontext(direkt, true);
  b.start(); await settle();
  const einstieg = b.getSnapshot().messages;
  assert.ok(einstieg[1].rueckfrage);
  b.restoreKontext(direkt, einstieg, null, true);
  b.start(); await settle();
  assert.deepEqual(erklaerungen, []);
  assert.equal(chats.length, 1);
  assert.equal(kataloge.length, 0);

  const anfrage = b.sendMessage("Wartezeit");
  await settle();
  assert.equal(kataloge.length, 1);
  assert.deepEqual(kataloge, [{ ctx: direkt, verlauf: b.getSnapshot().messages }]);
  assert.equal(kataloge[0].verlauf[2].content, "Wartezeit");
  assert.deepEqual(meldungen, ["beratung"]);
  b.cancel();
  b.aktualisiereKontext(kontext, true);
  b.start();
  alt.resolve(katalog("Ohne Antworten"));
  await anfrage;
  assert.deepEqual(erklaerungen, ["strategie"]);
  assert.deepEqual(kataloge[1], { ctx: kontext, verlauf: kataloge[0].verlauf });
  assert.equal(b.getSnapshot().katalog?.massnahmen[0].titel, "Mit Antworten");
  assert.deepEqual(meldungen, ["beratung", "katalog"]);
  assert.equal(chats.length, 2);
  await b.sendMessage("Was nun?");
  assert.deepEqual(chats, [direkt, direkt, kontext]);
});

test("a saved direct catalogue survives a detour through the questions without changes", async () => {
  const direkt = { ...kontext, antworten: {} };
  const bisher = katalog();
  const verlauf: Nachricht[] = [{ role: "user", content: "Einstieg" }, { role: "assistant", content: "Antwort" }];
  const aufrufe: string[] = [];
  const b = createBeratung({
    umsetzung: keinMaterial,
    erklaerung: async () => { aufrufe.push("Erklärung"); return ""; },
    chat: async () => { aufrufe.push("Chat"); return fertig("Neu"); },
    katalog: async () => { aufrufe.push("Katalog"); return katalog("Neu"); },
  });
  b.restoreKontext(direkt, verlauf, bisher, false);
  b.aktualisiereKontext(direkt, true);
  b.start(); await settle();
  assert.deepEqual(aufrufe, []);
  assert.deepEqual(b.getSnapshot().katalog, bisher);
});

test("without a marker, every second complete advice reply refreshes the catalogue; follow-up questions do not count", async () => {
  let kataloge = 0;
  const antworten = [
    fertig("Erste Antwort"),
    fertig("RÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung\nOPTION_B: Mitarbeitende"),
    fertig("Zweite Antwort"),
    fertig("Dritte Antwort [KATALOG_AKTUALISIEREN]"),
    fertig("Vierte Antwort"),
    fertig("Fünfte Antwort"),
  ];
  const beratung = setup({ chat: async () => antworten.shift()!, katalog: async () => { kataloge++; return katalog(); } });
  const verlauf: number[] = [];
  for (const frage of ["Eins", "Zwei", "Leitung", "Vier", "Fünf", "Sechs"]) {
    await beratung.sendMessage(frage);
    await settle();
    verlauf.push(kataloge);
  }
  assert.deepEqual(verlauf, [0, 0, 1, 2, 2, 3], "a refresh by marker starts the count again");
});

test("newer catalogue request wins even when an aborted adapter resolves late", async () => {
  const older = deferred<unknown>();
  const newer = deferred<unknown>();
  let calls = 0;
  let oldSignal: AbortSignal | undefined;
  const beratung = setup({ katalog: (_, __, signal) => {
    if (++calls === 1) { oldSignal = signal; return older.promise; }
    return newer.promise;
  } });
  const a = beratung.refreshKatalog();
  const b = beratung.refreshKatalog();
  assert.equal(oldSignal?.aborted, true);
  newer.resolve(katalog("Aktueller Katalog"));
  await b;
  older.resolve(katalog("Veralteter Katalog"));
  await a;
  assert.equal(beratung.getSnapshot().katalog?.massnahmen[0].titel, "Aktueller Katalog");
  assert.equal(beratung.getSnapshot().katalogRevision, 1);
  assert.equal(beratung.getSnapshot().katalogLoading, false);
});

test("a new message invalidates a catalogue being built from an older conversation", async () => {
  const older = deferred<unknown>();
  const reply = deferred<string>();
  let chats = 0;
  let calls = 0;
  const histories: Nachricht[][] = [];
  const beratung = setup({ chat: () => ++chats === 1 ? Promise.resolve(fertig("Erste Antwort")) : reply.promise.then(fertig), katalog: (_, history) => {
    histories.push(history);
    return ++calls === 1 ? older.promise : Promise.resolve(katalog("Aktuell"));
  } });
  await beratung.sendMessage("Erste Frage");
  const initial = beratung.refreshKatalog();
  const send = beratung.sendMessage("Neue Einschränkung");
  older.resolve(katalog("Alt"));
  await initial;
  assert.equal(beratung.getSnapshot().katalog, null);
  reply.resolve("Verstanden");
  await send;
  assert.deepEqual(histories[1].map((m) => m.content), ["Erste Frage", "Erste Antwort", "Neue Einschränkung", "Verstanden"]);
  assert.equal(beratung.getSnapshot().katalog?.massnahmen[0].titel, "Aktuell");
});

test("changed answers invalidate replies, explanations and catalogues from the old context", async () => {
  const explanation = deferred<string>();
  const reply = deferred<string>();
  const oldCatalog = deferred<unknown>();
  const signals: AbortSignal[] = [];
  const beratung = setup({
    erklaerung: (ctx, _, signal) => { signals.push(signal); return ctx.antworten.f1 === 4 ? explanation.promise : Promise.resolve("Neu"); },
    chat: (_, __, signal) => { signals.push(signal); return reply.promise.then(fertig); },
    katalog: (_, __, signal) => { signals.push(signal); return oldCatalog.promise; },
  });
  const refresh = beratung.refreshKatalog();
  const send = beratung.sendMessage("Alte Frage");
  const oldSignals = [...signals];
  beratung.setKontext({ ...kontext, antworten: { f1: 0 } }, true);
  assert.ok(oldSignals.every((signal) => signal.aborted));
  explanation.resolve("Alt");
  reply.resolve("Alt [KATALOG_AKTUALISIEREN]");
  oldCatalog.resolve(katalog("Alt"));
  await Promise.all([refresh, send]);
  await settle();
  assert.deepEqual(beratung.getSnapshot().messages, []);
  assert.equal(beratung.getSnapshot().erklaerungen.strategie, "Neu");
  assert.equal(beratung.getSnapshot().katalog, null);
  assert.equal(beratung.getSnapshot().chatLaed, false);
});

test("failed refresh preserves the accepted catalogue and does not announce success", async () => {
  let fail = false;
  const previousCatalogs: unknown[] = [];
  const beratung = setup({ katalog: async (_, __, ___, previous) => {
    previousCatalogs.push(previous);
    if (fail) return { massnahmen: [null] };
    return katalog("Bewährter Katalog");
  } });
  await beratung.refreshKatalog();
  fail = true;
  await beratung.refreshKatalog();
  assert.equal(beratung.getSnapshot().katalog?.massnahmen[0].titel, "Bewährter Katalog");
  assert.equal(beratung.getSnapshot().katalogRevision, 1);
  assert.ok(beratung.getSnapshot().katalogError);
  assert.equal(previousCatalogs[0], null);
  assert.deepEqual(previousCatalogs[1], beratung.getSnapshot().katalog);
});

test("Rückfrage interpretation owns choices and suppresses automatic refresh", async () => {
  let calls = 0;
  const beratung = setup({ chat: async () => fertig("RÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung\nOPTION_B: Mitarbeitende\n[KATALOG_AKTUALISIEREN]"), katalog: async () => { calls++; return katalog(); } });
  await beratung.sendMessage("Hilfe");
  assert.deepEqual(beratung.getSnapshot().messages[1].rueckfrage, { frage: "Welche Rolle?", optionen: ["Leitung", "Mitarbeitende"] });
  assert.equal(calls, 0);
  assert.ok(!beratung.getSnapshot().messages[1].content.includes("KATALOG_AKTUALISIEREN"));
});

test("a streaming reply shows no protocol lines, markers or half-received tokens", async () => {
  const reply = deferred<string>();
  let sende!: (partial: string) => void;
  const beratung = setup({ chat: (_, __, ___, onChunk) => { sende = onChunk; return reply.promise.then(fertig); } });
  const gesendet = beratung.sendMessage("Hilfe");
  const sichtbar = (partial: string) => { sende(partial); return beratung.getSnapshot().streamContent; };
  assert.equal(sichtbar("Guter Punkt."), "Guter Punkt.");
  assert.equal(sichtbar("Guter Punkt. RÜ"), "Guter Punkt.");
  assert.equal(sichtbar("Guter Punkt. RÜhren"), "Guter Punkt. RÜhren");
  assert.equal(sichtbar("Guter Punkt.\nRÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung"), "Guter Punkt.");
  assert.equal(sichtbar("Fertig. [KATALOG_AKT"), "Fertig.");
  assert.equal(sichtbar("Fertig. [KATALOG_AKTUALISIEREN] Weiter"), "Fertig.  Weiter");
  reply.resolve("Fertig.");
  await gesendet;
  assert.equal(beratung.getSnapshot().streamContent, null);
});

test("the introduction of a follow-up excludes the question, its options and markers", () => {
  const frage = { frage: "Welche Rolle?", optionen: ["Leitung", "Mitarbeitende"] };
  assert.equal(einleitung({ role: "assistant", content: "Danke.\n[KATALOG_AKTUALISIEREN]\nRÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung\nOPTION_B: Mitarbeitende", rueckfrage: frage }), "Danke.");
  assert.equal(einleitung({ role: "assistant", content: "RÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung\nOPTION_B: Mitarbeitende", rueckfrage: frage }), "");
});

test("unavailable AI and skipped categories make no transport calls", async () => {
  const unexpected = async () => { assert.fail("unexpected transport request"); };
  const beratung = setup({ chat: unexpected, erklaerung: unexpected, katalog: unexpected }, false);
  beratung.start();
  await beratung.sendMessage("Hallo");
  await beratung.refreshKatalog();
  beratung.setKontext({ ...kontext, antworten: {} }, true);
  await settle();
  assert.deepEqual(beratung.getSnapshot().messages, []);
  assert.deepEqual(beratung.getSnapshot().erklaerungen, {});
});

test("duplicate sends are blocked and error messages are not sent back to the model", async () => {
  const failure = deferred<string>();
  const histories: Nachricht[][] = [];
  const beratung = setup({ chat: (_, messages) => {
    histories.push(messages);
    return histories.length === 1 ? failure.promise.then(fertig) : Promise.resolve(fertig("Antwort"));
  } });
  const first = beratung.sendMessage("Erste Frage");
  await beratung.sendMessage("Doppelter Klick");
  assert.equal(histories.length, 1);
  failure.reject(new Error("offline"));
  await first;
  assert.equal(beratung.getSnapshot().messages[1].error, true);
  await beratung.sendMessage("Zweite Frage");
  assert.deepEqual(histories[1].map((m) => m.content), ["Erste Frage", "Zweite Frage"]);
});

async function einstieg(werte: Partial<BeratungKontext>) {
  const gesendet: Nachricht[][] = [];
  const beratung = createBeratung({ umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async (_, messages) => { gesendet.push(messages); return fertig("Antwort"); }, katalog: async () => katalog() });
  beratung.setKontext({ ...kontext, ...werte }, true);
  beratung.start();
  await settle();
  return gesendet[0][0].content;
}

test("the introduction names the municipality without a fixed article and invents no role", async () => {
  for (const orgName of ["Flensburg, Stadt", "Averlak", "Landkreis Harburg"]) {
    assert.equal(await einstieg({ orgName }), `Ich bin Amtsleitung im Bereich Personal. Meine Kommune: ${orgName}. Ich bewerte die Ebene: Gesamtverwaltung. Ich möchte jetzt mit der Beratung starten.`);
  }
  assert.equal(await einstieg({ positionFachbereich: "" }), "Ich bin Amtsleitung. Meine Kommune: Testkommune. Ich bewerte die Ebene: Gesamtverwaltung. Ich möchte jetzt mit der Beratung starten.");
  assert.equal(await einstieg({ funktion: " " }), "Ich arbeite im Bereich Personal. Meine Kommune: Testkommune. Ich bewerte die Ebene: Gesamtverwaltung. Ich möchte jetzt mit der Beratung starten.");
  assert.equal(await einstieg({ funktion: "", positionFachbereich: "" }), "Meine Kommune: Testkommune. Ich bewerte die Ebene: Gesamtverwaltung. Ich möchte jetzt mit der Beratung starten.");
});

test("restoring sends no second introduction, but an assessment restored before advice can start it", async () => {
  let chats = 0;
  const transport: BeratungTransport = { umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async () => { chats++; return fertig("Antwort"); }, katalog: async () => katalog() };
  const mitVerlauf = createBeratung(transport);
  mitVerlauf.restoreKontext(kontext, [{ role: "user", content: "Frage" }, { role: "assistant", content: "Antwort" }], katalog(), true);
  mitVerlauf.start();
  assert.equal(chats, 0);

  const ohneVerlauf = createBeratung(transport);
  ohneVerlauf.restoreKontext(kontext, [], null, true);
  ohneVerlauf.start();
  await settle();
  assert.equal(chats, 1);
  assert.equal(ohneVerlauf.getSnapshot().messages.length, 2);
});

test("a restored conversation resumes a missing catalogue only when AI is enabled", async () => {
  let chats = 0;
  const histories: Nachricht[][] = [];
  const messages: Nachricht[] = [{ role: "user", content: "Frage" }, { role: "assistant", content: "Antwort" }];
  const b = createBeratung({
    umsetzung: keinMaterial,
    erklaerung: async () => "Einschätzung",
    chat: async () => { chats++; return fertig("Einstieg"); },
    katalog: async (_, history) => { histories.push(history); return katalog(); },
  });
  b.restoreKontext(kontext, messages, null, false);
  await settle();
  assert.equal(histories.length, 0);
  b.restoreKontext(kontext, messages, null, true);
  b.start(); await settle();
  assert.equal(chats, 0);
  assert.deepEqual(histories, [messages]);
  assert.ok(b.getSnapshot().katalog);
});

test("updated evidence preserves conversation, refreshes stale output, and ignores late replies", async () => {
  const oldReply = deferred<string>();
  const seen: BeratungKontext[] = [];
  let calls = 0;
  const beratung = setup({
    chat: (ctx) => { seen.push(ctx); return ++calls === 1 ? Promise.resolve(fertig("Einstieg")) : calls === 2 ? oldReply.promise.then(fertig) : Promise.resolve(fertig("Aktuelle Antwort")); },
    katalog: async (ctx) => { seen.push(ctx); return katalog(`Antwort ${ctx.antworten.f1}`); },
  });
  beratung.start(); await settle();
  const send = beratung.sendMessage("Weitere Frage");
  const updated = { ...kontext, antworten: { f1: 0 } };
  beratung.aktualisiereKontext(updated, true);
  oldReply.resolve("Veraltete Antwort [KATALOG_AKTUALISIEREN]");
  await send; await settle();
  assert.equal(beratung.getSnapshot().messages.some((m) => m.content.includes("Veraltete Antwort")), false);
  assert.equal(beratung.getSnapshot().messages[1].content, "Einstieg");
  assert.equal(beratung.getSnapshot().katalog?.massnahmen[0].titel, "Antwort 0");
  beratung.start(); await settle();
  assert.equal(calls, 3, "the cancelled user turn resumes with updated evidence");
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Aktuelle Antwort");
  assert.equal(beratung.getSnapshot().messages.filter((m) => m.role === "user").length, 2);
  const requests = seen.length;
  beratung.aktualisiereKontext({ ...updated, antworten: { f1: 0 } }, true);
  beratung.start(); await settle();
  assert.equal(calls, 3, "returning to the completed conversation sends no second introduction");
  assert.equal(seen.length, requests, "unchanged evidence does not re-request output");
});

test("returning after cancellation resumes missing output without a second introduction", async () => {
  let chats = 0;
  let kataloge = 0;
  const first = deferred<unknown>();
  const b = setup({ chat: async () => { chats++; return fertig("Einstieg"); }, katalog: async () => ++kataloge === 1 ? first.promise : katalog() });
  b.start(); await settle();
  b.cancel();
  b.aktualisiereKontext(kontext, true); b.start();
  first.resolve(katalog("Alt")); await settle();
  assert.equal(chats, 1);
  assert.equal(kataloge, 2);
  assert.equal(b.getSnapshot().katalog?.massnahmen[0].titel, "Lernzeit vereinbaren");
});

test("returning after a cancelled introduction resumes its reply without duplicating the user message", async () => {
  const oldReply = deferred<string>();
  const newReply = deferred<string>();
  const histories: Nachricht[][] = [];
  const contexts: BeratungKontext[] = [];
  const b = setup({ chat: (ctx, messages) => {
    contexts.push(ctx);
    histories.push(messages);
    return (histories.length === 1 ? oldReply.promise : newReply.promise).then(fertig);
  } });
  b.start(); await settle();
  const introduction = b.getSnapshot().messages[0];
  b.cancel();
  b.aktualisiereKontext({ ...kontext, antworten: { f1: 0 } }, true);
  b.start(); b.start();
  assert.equal(histories.length, 2, "resume once even when reentry is requested twice");
  assert.deepEqual(histories[1], [introduction]);
  assert.equal(contexts[1].antworten.f1, 0);
  oldReply.resolve("Veralteter Einstieg"); await settle();
  assert.equal(b.getSnapshot().chatLaed, true, "the old completion cannot end the new request");
  newReply.resolve("Aktueller Einstieg"); await settle();
  assert.deepEqual(b.getSnapshot().messages, [introduction, { role: "assistant", content: "Aktueller Einstieg" }]);
  b.start(); await settle();
  assert.equal(histories.length, 2, "completed conversations do not restart");
});

test("restored unanswered turns resume their existing history", async () => {
  const first: Nachricht[] = [{ role: "user", content: "Einstieg" }];
  const later: Nachricht[] = [...first, { role: "assistant", content: "Antwort" }, { role: "user", content: "Weitere Frage" }];
  for (const messages of [first, later]) {
    const histories: Nachricht[][] = [];
    const b = createBeratung({
      umsetzung: keinMaterial,
      erklaerung: async () => "Einschätzung",
      katalog: async () => katalog(),
      chat: async (_, history) => { histories.push(history); return fertig("Fortgesetzt"); },
    });
    b.restoreKontext(kontext, messages, katalog(), true);
    b.start(); await settle();
    assert.deepEqual(histories, [messages]);
    assert.deepEqual(b.getSnapshot().messages, [...messages, { role: "assistant", content: "Fortgesetzt" }]);
  }
});

const halb = (text: string): ChatAntwort => ({ text, vollstaendig: false });

test("an incomplete reply is kept and marked, and continuing appends to the same reply", async () => {
  const antworten: ChatAntwort[] = [halb("Das braucht politische Rückendeckung und ei"), fertig(" ein klares Mandat.")];
  const histories: Nachricht[][] = [];
  let sende!: (partial: string) => void;
  const fortsetzung = deferred<void>();
  const beratung = setup({ chat: async (_, history, __, onChunk) => {
    histories.push(history);
    if (histories.length === 2) { sende = onChunk; await fortsetzung.promise; }
    return antworten.shift()!;
  } });
  await beratung.sendMessage("Was brauche ich?");
  const [frage, teil] = beratung.getSnapshot().messages;
  assert.deepEqual(teil, { role: "assistant", content: "Das braucht politische Rückendeckung und ei", unvollstaendig: true });

  const fortgesetzt = beratung.fortsetzen();
  assert.equal(beratung.getSnapshot().chatLaed, true);
  assert.equal(beratung.getSnapshot().messages.length, 2, "the incomplete reply stays while it is continued");
  const [, , anweisung] = histories[1];
  assert.deepEqual(histories[1].slice(0, 2), [frage, { role: "assistant", content: "Das braucht politische Rückendeckung und" }], "the model continues after the last complete word");
  assert.equal(anweisung.role, "user");
  assert.match(anweisung.content, /unterbrochen.*fort/);
  sende(" ein klares");
  assert.equal(beratung.getSnapshot().streamContent, "Das braucht politische Rückendeckung und ein klares", "the stream shows the whole reply");
  fortsetzung.resolve();
  await fortgesetzt;
  assert.deepEqual(beratung.getSnapshot().messages, [frage, { role: "assistant", content: "Das braucht politische Rückendeckung und ein klares Mandat." }], "one complete reply, without the continuation request");
  await beratung.fortsetzen();
  assert.equal(histories.length, 2, "a complete reply is not continued");
});

test("a continued reply stays within the message limit, and a reply at the limit is not continued", async () => {
  const woerter = (n: number) => "Wort ".repeat(n);
  const antworten: ChatAntwort[] = [halb(woerter(3_000) + "hal"), fertig(woerter(2_000) + "Ende.")];
  const histories: Nachricht[][] = [];
  const beratung = setup({ chat: async (_, history) => { histories.push(history); return antworten.shift() ?? fertig("Weiter"); } });
  await beratung.sendMessage("Bitte ausführlich");
  assert.equal(fortsetzbareAntwort(beratung.getSnapshot().messages), 1);
  await beratung.fortsetzen();
  const antwort = beratung.getSnapshot().messages[1];
  assert.ok(antwort.content.length <= MAX_KI_NACHRICHT_ZEICHEN, `${antwort.content.length} characters`);
  assert.equal(antwort.unvollstaendig, true, "the cut text is marked even though the provider finished");
  assert.match(antwort.content, /Wort$/, "cut after a whole word");
  assert.equal(fortsetzbareAntwort(beratung.getSnapshot().messages), -1, "too little room is left to continue");
  await beratung.fortsetzen();
  assert.equal(histories.length, 2);
  assert.doesNotThrow(() => waehleKiVerlauf(beratung.getSnapshot().messages), "later requests still accept the conversation");
  await beratung.sendMessage("Danke");
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Weiter");
});

test("an incomplete reply refreshes no catalogue; postponed and requested refreshes wait for the complete reply", async () => {
  const laufend = deferred<unknown>();
  let kataloge = 0;
  const antworten: ChatAntwort[] = [fertig("Erste Antwort"), halb("Das braucht ein klares Mandat. [KATALOG_AKTUALISIEREN]"), halb("Und"), fertig("Zuerst die Leitung gewinnen.")];
  const beratung = setup({
    chat: async () => antworten.shift()!,
    katalog: () => ++kataloge === 1 ? laufend.promise : Promise.resolve(katalog("Neu")),
  });
  await beratung.sendMessage("Erste Frage");
  const alt = beratung.refreshKatalog();
  await beratung.sendMessage("Zweite Frage");
  laufend.resolve(katalog("Alt"));
  await alt; await settle();
  assert.equal(kataloge, 1, "neither the marker nor the postponed refresh runs for an incomplete reply");
  assert.equal(beratung.getSnapshot().katalog, null);
  assert.equal(beratung.getSnapshot().messages.at(-1)?.unvollstaendig, true);
  await beratung.fortsetzen(); await settle();
  assert.equal(kataloge, 1, "a continuation that stops again still waits");
  await beratung.fortsetzen(); await settle();
  assert.equal(kataloge, 2);
  assert.equal(beratung.getSnapshot().katalog?.massnahmen[0].titel, "Neu");
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Das braucht ein klares Mandat. Zuerst die Leitung gewinnen.", "a cut-off last word is written again");
});

test("a late continuation cannot update newer state, and the incomplete reply can be continued again", async () => {
  const alteFortsetzung = deferred<ChatAntwort>();
  let chats = 0;
  let sende!: (partial: string) => void;
  const beratung = setup({ chat: (_, __, ___, onChunk) => {
    chats++;
    if (chats === 1) return Promise.resolve(halb("Erster Teil und mehr"));
    if (chats === 2) { sende = onChunk; return alteFortsetzung.promise; }
    return Promise.resolve(fertig("mehr Text."));
  } });
  beratung.start(); await settle();
  const [einstieg, teil] = beratung.getSnapshot().messages;
  assert.equal(teil.unvollstaendig, true);
  const alt = beratung.fortsetzen();
  beratung.aktualisiereKontext({ ...kontext, antworten: { f1: 0 } }, true);
  sende("Veraltet");
  alteFortsetzung.resolve(fertig("Veraltet."));
  await alt; await settle();
  assert.equal(beratung.getSnapshot().streamContent, null);
  assert.equal(beratung.getSnapshot().chatLaed, false);
  assert.deepEqual(beratung.getSnapshot().messages[1], teil, "the stale continuation is ignored and the reply stays incomplete");
  beratung.start(); await settle();
  assert.equal(chats, 2, "returning to the conversation neither continues nor introduces again");
  await beratung.fortsetzen();
  assert.deepEqual(beratung.getSnapshot().messages, [einstieg, { role: "assistant", content: "Erster Teil und mehr Text." }]);
});

test("a failed continuation keeps the reply incomplete and can be tried again; a reply without a whole word is answered again", async () => {
  const histories: Nachricht[][] = [];
  const antworten: (ChatAntwort | Error)[] = [halb("Gute Antw"), new Error("offline"), fertig("Antwort."), halb("Gut"), fertig("Neu.")];
  const beratung = setup({ chat: async (_, history) => {
    histories.push(history);
    const antwort = antworten.shift()!;
    if (antwort instanceof Error) throw antwort;
    return antwort;
  } });
  await beratung.sendMessage("Frage");
  await beratung.fortsetzen();
  const [, teil, fehler] = beratung.getSnapshot().messages;
  assert.equal(teil.unvollstaendig, true);
  assert.equal(fehler.error, true);
  await beratung.fortsetzen();
  assert.deepEqual(beratung.getSnapshot().messages, [{ role: "user", content: "Frage" }, { role: "assistant", content: "Gute Antwort." }], "the error notice of the failed attempt is dropped");

  await beratung.sendMessage("Noch eine");
  await beratung.fortsetzen();
  assert.deepEqual(histories.at(-1)?.map((m) => m.content), ["Frage", "Gute Antwort.", "Noch eine"], "without a complete word the question is sent again");
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Neu.");
});

test("an incomplete follow-up is not interpreted, and its visible text hides the protocol", async () => {
  const beratung = setup({ chat: async () => halb("Gut.\nRÜCKFRAGE: Welche Rolle?\nOPTION_A: Leitung\nOPTION_B: Mitarb") });
  await beratung.sendMessage("Hilfe");
  const teil = beratung.getSnapshot().messages[1];
  assert.equal(teil.rueckfrage, undefined);
  assert.equal(sichtbarerText(teil), "Gut.");
  assert.equal(fortsetzbareAntwort(beratung.getSnapshot().messages), 1);
  assert.equal(fortsetzbareAntwort([...beratung.getSnapshot().messages, { role: "user", content: "Weiter" }]), -1);
});

test("catalogue requests leave out an incomplete reply, and a failed continuation keeps a queued refresh waiting", async () => {
  const histories: Nachricht[][] = [];
  const antworten: (ChatAntwort | Error)[] = [halb("Das braucht ein Mandat. [KATALOG_AKTUALISIEREN]"), new Error("offline"), fertig("Und Zeit.")];
  const beratung = setup({
    chat: async () => { const a = antworten.shift()!; if (a instanceof Error) throw a; return a; },
    katalog: async (_, history) => { histories.push(history); return katalog(); },
  });
  await beratung.sendMessage("Frage");
  await beratung.refreshKatalog();
  assert.deepEqual(histories[0].map((m) => m.content), ["Frage"], "a manual refresh sends the conversation without the incomplete reply");
  await beratung.fortsetzen(); await settle();
  assert.equal(histories.length, 1, "the failed continuation does not release the requested refresh");
  await beratung.fortsetzen(); await settle();
  assert.equal(histories.length, 2);
  assert.deepEqual(histories[1].map((m) => m.content), ["Frage", "Das braucht ein Mandat. Und Zeit."]);
});

test("a failed retry or a continuation without new text keeps the incomplete reply", async () => {
  const antworten: (ChatAntwort | Error)[] = [halb("Gut"), new Error("offline"), halb("Ein Teil der Antw"), halb("")];
  const beratung = setup({ chat: async () => { const a = antworten.shift()!; if (a instanceof Error) throw a; return a; } });
  await beratung.sendMessage("Frage");
  const kurz = beratung.getSnapshot().messages[1];
  await beratung.fortsetzen();
  assert.deepEqual(beratung.getSnapshot().messages[1], kurz, "a reply without a whole word stays when answering it again fails");
  assert.equal(fortsetzbareAntwort(beratung.getSnapshot().messages), 1);

  await beratung.sendMessage("Zweite Frage");
  const teil = beratung.getSnapshot().messages.at(-1)!;
  await beratung.fortsetzen();
  const messages = beratung.getSnapshot().messages;
  assert.deepEqual(messages.at(-2), teil, "a continuation that breaks off without text keeps the whole reply");
  assert.equal(messages.at(-1)?.error, true);
});

test("a refresh requested at the end of an incomplete reply survives a reload", async () => {
  let kataloge = 0;
  const beratung = createBeratung({ umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async () => fertig("Mandat einholen."), katalog: async () => { kataloge++; return katalog("Neu"); } });
  beratung.restoreKontext(kontext, [{ role: "user", content: "Frage" }, { role: "assistant", content: "Das braucht ein Mandat. [KATALOG_AKTUALISIEREN]", unvollstaendig: true }], katalog(), true);
  await beratung.fortsetzen(); await settle();
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Das braucht ein Mandat. Mandat einholen.");
  assert.equal(kataloge, 1);
});

test("a refresh postponed for an incomplete reply survives a reload", async () => {
  const laufend = deferred<unknown>();
  const antworten: ChatAntwort[] = [fertig("Erste Antwort"), halb("Das braucht ein Mandat. ")];
  const beratung = setup({ chat: async () => antworten.shift()!, katalog: () => laufend.promise });
  await beratung.sendMessage("Erste Frage");
  void beratung.refreshKatalog();
  await beratung.sendMessage("Zweite Frage");
  laufend.resolve(katalog("Alt")); await settle();
  const gespeichert = beratung.getSnapshot().messages;
  assert.equal(sichtbarerText(gespeichert.at(-1)!).trim(), "Das braucht ein Mandat.", "the kept refresh stays invisible");

  let kataloge = 0;
  const neu = createBeratung({ umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async () => fertig("Und Zeit."), katalog: async () => { kataloge++; return katalog("Neu"); } });
  neu.restoreKontext(kontext, gespeichert, katalog("Alt"), true);
  await neu.fortsetzen(); await settle();
  assert.equal(neu.getSnapshot().messages.at(-1)?.content, "Das braucht ein Mandat. Und Zeit.");
  assert.equal(kataloge, 1, "the refresh the new turn postponed runs for the complete reply");
});

test("a continuation that starts with a list keeps its line breaks", async () => {
  const antworten: ChatAntwort[] = [halb("Drei Schritte helfen: "), fertig("\n\n1. Leitung gewinnen.")];
  let sende!: (partial: string) => void;
  const beratung = setup({ chat: async (_, __, ___, onChunk) => { sende = onChunk; return antworten.shift()!; } });
  await beratung.sendMessage("Was tun?");
  const fortgesetzt = beratung.fortsetzen();
  sende("\n\n1. Leitung");
  assert.equal(beratung.getSnapshot().streamContent, "Drei Schritte helfen: \n\n1. Leitung");
  await fortgesetzt;
  assert.equal(beratung.getSnapshot().messages.at(-1)?.content, "Drei Schritte helfen: \n\n1. Leitung gewinnen.");
});

test("a manual refresh during an incomplete reply keeps a postponed refresh for the complete reply", async () => {
  const erste = deferred<ChatAntwort>();
  const antworten = [() => erste.promise, async () => fertig("Und Zeit.")];
  let kataloge = 0;
  const beratung = setup({ chat: () => antworten.shift()!(), katalog: async () => { kataloge++; return katalog(); } });
  const gesendet = beratung.sendMessage("Frage");
  void beratung.refreshKatalog();
  erste.resolve(halb("Das braucht ein Mandat. "));
  await gesendet; await settle();
  assert.equal(kataloge, 0, "the postponed refresh waits for the complete reply");
  await beratung.refreshKatalog();
  assert.equal(kataloge, 1);
  await beratung.fortsetzen(); await settle();
  assert.equal(kataloge, 2, "the postponed refresh still runs once the reply is complete");
});

test("a continuation that ends without text keeps the incomplete reply", async () => {
  const antworten: ChatAntwort[] = [halb("Ein Teil der Antw"), fertig("")];
  const beratung = setup({ chat: async () => antworten.shift()! });
  await beratung.sendMessage("Frage");
  const teil = beratung.getSnapshot().messages[1];
  await beratung.fortsetzen();
  assert.deepEqual(beratung.getSnapshot().messages[1], teil);
  assert.equal(fortsetzbareAntwort(beratung.getSnapshot().messages), 1);
});

test("a reload does not revive the refresh of an older incomplete reply", async () => {
  let kataloge = 0;
  const beratung = createBeratung({ umsetzung: keinMaterial, erklaerung: async () => "Einschätzung", chat: async () => fertig("Noch eine Antwort."), katalog: async () => { kataloge++; return katalog(); } });
  beratung.restoreKontext(kontext, [
    { role: "user", content: "Frage" },
    { role: "assistant", content: "Teil. [KATALOG_AKTUALISIEREN]", unvollstaendig: true },
    { role: "user", content: "Weiter" },
    { role: "assistant", content: "Antwort." },
  ], katalog(), true);
  await beratung.sendMessage("Noch eine"); await settle();
  assert.equal(kataloge, 0);
});

test("usage reports only a real advice start and the first accepted catalogue", async () => {
  const meldungen: string[] = [];
  const spaet = deferred<unknown>();
  let aufrufe = 0;
  const beratung = createBeratung({
    umsetzung: keinMaterial,
    erklaerung: async () => "",
    chat: async () => fertig("Antwort"),
    katalog: async () => ++aufrufe === 1 ? spaet.promise : katalog(),
  }, { melde: (aktion) => meldungen.push(aktion) });
  beratung.setKontext(kontext, false);
  beratung.start();
  assert.deepEqual(meldungen, []);
  beratung.setKontext(kontext, true);
  beratung.start();
  await settle();
  assert.deepEqual(meldungen, ["beratung"]);
  await beratung.refreshKatalog();
  spaet.resolve(katalog("Veraltet"));
  await settle();
  await beratung.refreshKatalog();
  const stand = beratung.getSnapshot();
  beratung.restoreKontext(kontext, stand.messages, stand.katalog, true);
  beratung.start();
  assert.deepEqual(meldungen, ["beratung", "katalog"]);
});

test("explicit catalogue feedback refreshes after the complete reply even without a marker", async () => {
  const reply = deferred<string>();
  const histories: Nachricht[][] = [];
  const b = setup({
    chat: () => reply.promise.then(fertig),
    katalog: async (_, history) => { histories.push(history); return katalog(); },
  });
  await b.refreshKatalog();
  const feedback = b.sendMessage("Bitte ohne Budget planen.", true);
  assert.equal(histories.length, 1);
  reply.resolve("Ich berücksichtige das.");
  await feedback;
  assert.deepEqual(histories.map((h) => h.map((m) => m.content)), [[], ["Bitte ohne Budget planen.", "Ich berücksichtige das."]]);
});

test("refresh uses the latest pin decision, preserves the entire measure and ignores provider pins", async () => {
  const first = katalog();
  first.massnahmen[0].quellen = [{ art: "Projekt", titel: "Beispiel", url: "https://example.org/", datum: "2025-01-01" }];
  const other = katalog("Neu").massnahmen[0];
  const changed = { ...first.massnahmen[0], beschreibung: "Geändert", quellen: [] };
  const pending = deferred<unknown>();
  const b = setup({ katalog: () => pending.promise });
  b.restoreKontext(kontext, [], first, true);
  const refresh = b.refreshKatalog();
  b.wechsleFixierung(first.massnahmen[0]);
  pending.resolve({ ...first, massnahmen: [{ ...other, fixiert: true }, changed] });
  await refresh;
  const pinned = { ...first.massnahmen[0], fixiert: true };
  assert.deepEqual(b.getSnapshot().katalog?.massnahmen, [pinned, other]);
  const next = b.refreshKatalog();
  b.wechsleFixierung(b.getSnapshot().katalog!.massnahmen[0]);
  await next;
  assert.deepEqual(b.getSnapshot().katalog?.massnahmen, [other, changed]);
  assert.equal(b.getSnapshot().katalogRevision, 2, "pinning does not count as a refresh");
});

test("pins survive missing suggestions, answer edits and a reload before returning to advice", async () => {
  const b = setup({ katalog: async () => katalog("Anderer Vorschlag") });
  b.restoreKontext(kontext, [{ role: "user", content: "Frage" }, { role: "assistant", content: "Antwort" }], katalog(), true);
  b.wechsleFixierung(b.getSnapshot().katalog!.massnahmen[0]);
  const pinned = b.getSnapshot().katalog!.massnahmen[0];
  await b.refreshKatalog();
  assert.deepEqual(b.getSnapshot().katalog?.massnahmen, [pinned, katalog("Anderer Vorschlag").massnahmen[0]]);
  b.verwerfeAuswertung();
  const saved = b.getSnapshot();
  assert.deepEqual(saved.katalog?.massnahmen, [pinned]);
  const updated = { ...kontext, antworten: { f1: 0 } };
  b.restoreKontext(updated, saved.messages, saved.katalog, false);
  b.aktualisiereKontext(updated, true);
  await settle();
  assert.deepEqual(b.getSnapshot().katalog?.massnahmen, [pinned, katalog("Anderer Vorschlag").massnahmen[0]]);
  assert.equal(b.getSnapshot().katalog?.nurFixierte, undefined);
  b.setKontext(kontext, true);
  assert.equal(b.getSnapshot().katalog, null, "a new assessment does not inherit pins");
});

test("switching cancels every old request, resumes a pending turn once and respects Ohne KI", async () => {
  const alt = deferred<string>();
  const abbrueche: AbortSignal[] = [];
  const aufrufe: string[] = [];
  const antwort = async (art: string, ctx: BeratungKontext, signal: AbortSignal) => {
    aufrufe.push(`${art}:${ctx.kiAnbieter}`);
    if (ctx.kiAnbieter === "mistral") {
      abbrueche.push(signal);
      return alt.promise;
    }
    return "Neu";
  };
  const b = createBeratung({
    umsetzung: keinMaterial,
    erklaerung: (ctx, _, signal) => antwort("text", ctx, signal),
    chat: async (ctx, _, signal, chunk) => {
      const text = await antwort("chat", ctx, signal);
      chunk(text);
      return fertig(text);
    },
    katalog: async (ctx, _, signal) => katalog(await antwort("katalog", ctx, signal)),
  });
  b.setKontext({ ...kontext, kiAnbieter: "mistral" }, true);
  b.start();
  b.aktualisiereKontext({ ...kontext, kiAnbieter: null }, false);
  b.start();
  await b.sendMessage("Pause");
  await b.refreshKatalog();
  assert.equal(abbrueche.length, 3);
  assert.ok(abbrueche.every((s) => s.aborted));
  assert.equal(aufrufe.length, 3);
  b.aktualisiereKontext({ ...kontext, kiAnbieter: "anthropic" }, true);
  b.start();
  await settle();
  alt.resolve("Veraltet");
  await settle();
  const stand = b.getSnapshot();
  assert.equal(stand.messages.length, 2);
  assert.equal(stand.messages[1].content, "Neu");
  assert.equal(stand.streamContent, null);
  assert.equal(stand.erklaerungen.strategie, "Neu");
  assert.equal(stand.katalog?.massnahmen[0].titel, "Neu");
  assert.deepEqual(aufrufe.slice(3).sort(), ["chat:anthropic", "katalog:anthropic", "text:anthropic"]);
  b.aktualisiereKontext({ ...kontext, kiAnbieter: null }, false);
  assert.deepEqual(b.getSnapshot().erklaerungen, {});
  assert.equal(b.getSnapshot().katalog, stand.katalog);
  assert.equal(b.getSnapshot().messages, stand.messages);
});

test("materials are created once on demand, retained on refresh and never attached to a rewrite", async () => {
  const calls: string[] = [];
  const b = setup({
    umsetzung: async (_, __, { art }) => { calls.push(art); return art === "plan" ? plan : vorlage; },
    katalog: async () => katalog("Anderer Titel"),
  });
  const ursprung = katalog();
  const massnahme = ursprung.massnahmen[0];
  b.restoreKontext(kontext, [], ursprung, true);
  assert.deepEqual(calls, []);
  await b.erstelleMaterial({ massnahme, art: "plan", teamgroesse: 3 });
  await b.erstelleMaterial({ massnahme, art: "vorlage" });
  await b.erstelleMaterial({ massnahme, art: "plan" });
  assert.deepEqual(calls, ["plan", "vorlage"]);
  const { material } = b.getSnapshot();
  assert.equal(material.length, 1);
  assert.equal(material[0].teamgroesse, 3);
  assert.deepEqual(material[0].plan, plan);
  assert.deepEqual(material[0].vorlage, vorlage);
  assert.ok(materialPasst(material[0], massnahme, kontext));
  assert.ok(!materialPasst(material[0], massnahme, { ...kontext, funktion: "Team" }));
  await b.refreshKatalog();
  assert.ok(!materialPasst(material[0], b.getSnapshot().katalog!.massnahmen[0], kontext));
  assert.deepEqual(b.getSnapshot().material, material);
  b.restoreKontext(kontext, [], ursprung, false, material);
  assert.deepEqual(b.getSnapshot().material, material);
});

test("bad or stale implementation responses cannot replace saved work", async () => {
  const pending = deferred<unknown>();
  const b = setup({ umsetzung: async (_, __, { art }) => art === "vorlage" ? {} : pending.promise });
  const k = katalog();
  const massnahme = k.massnahmen[0];
  b.restoreKontext(kontext, [], k, true);
  await b.erstelleMaterial({ massnahme, art: "vorlage" });
  assert.ok(b.getSnapshot().materialFehler);
  const anfrage = b.erstelleMaterial({ massnahme, art: "plan" });
  b.aktualisiereKontext({ ...kontext, funktion: "Team" }, true);
  pending.resolve(plan);
  await anfrage;
  assert.deepEqual(b.getSnapshot().material, []);
  assert.equal(b.getSnapshot().materialAuftrag, null);
});

test("document text stays out of history, cancels stale catalogues and clears on a provider change", async () => {
  const alt = deferred<unknown>();
  const aufrufe: (string[] | undefined)[] = [];
  const b = setup({
    chat: async (...args) => { aufrufe.push(args[5]); return fertig("Antwort"); },
    katalog: async (...args) => { aufrufe.push(args[5]); return alt.promise; },
  });
  const doc = { name: "privat.txt", text: "Interne Notiz" };
  b.setzeDokumente([doc]);
  await b.sendMessage("Frage");
  const refresh = b.refreshKatalog();
  assert.deepEqual(aufrufe, [[doc.text], [doc.text]]);
  assert.doesNotMatch(JSON.stringify(b.getSnapshot().messages), /privat|Interne Notiz/);
  b.setzeDokumente([]);
  alt.resolve(katalog());
  await refresh;
  assert.equal(b.getSnapshot().katalog, null);
  b.setzeDokumente([doc]);
  b.aktualisiereKontext({ ...kontext, kiAnbieter: "openai" }, true);
  assert.deepEqual(b.getSnapshot().dokumente, []);
  await b.sendMessage("Noch eine Frage");
  assert.equal(aufrufe.at(-1), undefined);
});

test("chart markers are hidden in partial replies and only select a known comparison", () => {
  assert.equal(sichtbarerStream("Antwort [DIAGRAMM_SCHUL"), "Antwort");
  const { text, diagramm } = teileAntwort("Vergleich [DIAGRAMM_BEREICHE][DIAGRAMM_SCHULDEN]");
  assert.equal(text, "Vergleich ");
  assert.equal(diagramm, "[DIAGRAMM_BEREICHE]");
  assert.equal(teileAntwort("Vergleich [DIAGRAMM_BEREICHE: 95]").diagramm, undefined);
});
