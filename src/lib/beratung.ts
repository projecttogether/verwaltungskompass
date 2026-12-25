import type { Dokument } from "./dokumente";
import { materialSchema, materialPasst, type Material, type MaterialArt } from "./umsetzung";
import { berechneScore, EBENEN, type Ebene, type Kategorie } from "./reifegrad-model";
import { leseKatalog, mitFixierten, nurFixierte, type Katalog, type Massnahme } from "./massnahmenkatalog";
import type { KiAnbieter } from "./ki-auswahl";
import { MAX_KI_NACHRICHT_ZEICHEN } from "./ki-verlauf";

export interface BeratungKontext {
  kiAnbieter: KiAnbieter | null;
  orgName: string;
  orgTyp: string;
  /** Details prepared by the member's organisation. */
  vorgaben?: string;
  funktion: string;
  positionFachbereich: string;
  ebene: Ebene;
  antworten: Record<string, number>;
}

export interface Nachricht {
  role: "user" | "assistant";
  content: string;
  rueckfrage?: { frage: string; optionen: string[] };
  error?: boolean;
  /**
   * The reply stopped before its end, at the output limit or because the connection broke.
   * `content` is the raw text received so far; `fortsetzen` continues it.
   */
  unvollstaendig?: boolean;
}

export interface ChatAntwort {
  text: string;
  /** False when the provider stopped at its output limit or the stream broke off. */
  vollstaendig: boolean;
}

export interface MaterialAuftrag {
  massnahme: Massnahme;
  art: MaterialArt;
  teamgroesse?: number;
}

export interface BeratungTransport {
  umsetzung(kontext: BeratungKontext, messages: Nachricht[], auftrag: MaterialAuftrag, signal: AbortSignal): Promise<unknown>;
  erklaerung(kontext: BeratungKontext, kategorie: Kategorie, signal: AbortSignal): Promise<string>;
  chat(kontext: BeratungKontext, messages: Nachricht[], signal: AbortSignal, onChunk: (partial: string) => void, bewertungId?: string, dokumente?: string[]): Promise<ChatAntwort>;
  katalog(kontext: BeratungKontext, messages: Nachricht[], signal: AbortSignal, bisherigerKatalog: Katalog | null, bewertungId?: string, dokumente?: string[]): Promise<unknown>;
}

interface BeratungStand {
  dokumente: Dokument[];
  material: Material[];
  materialAuftrag: MaterialAuftrag | null;
  materialFehler: string | null;
  messages: Nachricht[];
  chatLaed: boolean;
  /** The reply being streamed, already safe to show (see `sichtbarerStream`). */
  streamContent: string | null;
  katalog: Katalog | null;
  katalogLoading: boolean;
  katalogError: string | null;
  katalogRevision: number;
  erklaerungen: Record<string, string>;
  erklaerungLaed: Record<string, boolean>;
}

function leererStand(): BeratungStand {
  return { dokumente: [], material: [], materialAuftrag: null, materialFehler: null, messages: [], chatLaed: false, streamContent: null, katalog: null, katalogLoading: false, katalogError: null, katalogRevision: 0, erklaerungen: {}, erklaerungLaed: {} };
}

// The reply protocol from beratung-protokoll.ts. This module is the only place that parses it.
const RUECKFRAGE = "RÜCKFRAGE:";
const DIAGRAMME = ["[DIAGRAMM_BEREICHE]", "[DIAGRAMM_SCHULDEN]"] as const;

export function teileAntwort(antwort: string) {
  const diagramm = DIAGRAMME.find(token => antwort.includes(token));
  const text = DIAGRAMME.reduce<string>((t, token) => t.replaceAll(token, ""), antwort);
  return { text, diagramm };
}

const KATALOG_MARKER = "[KATALOG_AKTUALISIEREN]";
// Every reply, also one grown by continuations, must fit the per-message limit of later requests
// and saved assessments, with room for a kept refresh marker. A reply with less room left than
// MIN_FORTSETZUNG is not continued.
const MAX_ANTWORT = MAX_KI_NACHRICHT_ZEICHEN - KATALOG_MARKER.length;
const MIN_FORTSETZUNG = 1_000;
// Sent after an incomplete reply to continue it; it is not part of the conversation.
const FORTSETZUNG = "Deine letzte Antwort wurde unterbrochen. Setze sie direkt nach ihrem letzten Wort fort, ohne etwas zu wiederholen und ohne Einleitung.";
// Models often forget the refresh marker: after this many complete advice replies (not
// follow-up questions) since the last catalogue request, the catalogue refreshes anyway.
const ANTWORTEN_BIS_AKTUALISIERUNG = 2;

/** Text of an advice reply before its follow-up question; the question and its options render separately. */
export function einleitung(nachricht: Nachricht): string {
  return nachricht.content.split(/(?:^|\n)RÜCKFRAGE:/)[0].replaceAll(KATALOG_MARKER, "").trim();
}

// Start of a token cut off at the end of a partial reply, or -1.
function angeschnittenesToken(text: string, token: string) {
  for (let l = Math.min(token.length - 1, text.length); l >= 2; l--) {
    if (text.endsWith(token.slice(0, l))) return text.length - l;
  }
  return -1;
}

/**
 * The part of a streaming reply that can be shown: everything before the follow-up
 * question, without catalogue markers, and without a token that is still arriving.
 */
export function sichtbarerStream(teil: string): string {
  const text = teil.replaceAll(KATALOG_MARKER, "");
  const schnitte = [text.indexOf(RUECKFRAGE), angeschnittenesToken(text, RUECKFRAGE), ...[KATALOG_MARKER, ...DIAGRAMME].map(t => angeschnittenesToken(text, t))].filter((i) => i >= 0);
  return schnitte.length > 0 ? text.slice(0, Math.min(...schnitte)).trimEnd() : text;
}

/** Text of a reply that can be shown; an incomplete reply shows what its stream showed. */
export function sichtbarerText(nachricht: Nachricht): string {
  return nachricht.unvollstaendig ? sichtbarerStream(nachricht.content) : nachricht.content;
}

/** Index of the reply that `fortsetzen` continues: an incomplete reply followed only by error notices, or -1. */
export function fortsetzbareAntwort(messages: Nachricht[]): number {
  const i = messages.findLastIndex((m) => !m.error);
  const m = messages[i];
  return m?.role === "assistant" && m.unvollstaendig && m.content.replaceAll(KATALOG_MARKER, "").length <= MAX_ANTWORT - MIN_FORTSETZUNG ? i : -1;
}

// The text up to its last whitespace, so a continuation never starts inside a cut-off word;
// empty without a complete word.
function bisZumLetztenWort(text: string) {
  const basis = text.slice(0, text.search(/\s\S*$/) + 1);
  return basis.trim() ? basis : "";
}

// Continued text after `basis`: leading spaces go, line breaks stay, so a paragraph or list
// that starts the continuation keeps its own line.
function fortgesetzt(basis: string, teil: string) {
  return basis ? basis + teil.replace(/^[ \t]+/, "") : teil;
}

// A reply longer than MAX_ANTWORT ends at its last whole word within the limit.
function aufGrenze(text: string) {
  if (text.length <= MAX_ANTWORT) return text;
  const anfang = text.slice(0, MAX_ANTWORT);
  return bisZumLetztenWort(anfang).trimEnd() || anfang;
}

function interpretiereAntwort(raw: string) {
  const content = raw.replaceAll(KATALOG_MARKER, "").trim();
  if (!content) throw new Error("Leere Beratungsantwort");
  const frage = content.match(/(?:^|\n)RÜCKFRAGE:\s*([^\n]+)/)?.[1]?.trim();
  const optionen = Array.from(content.matchAll(/(?:^|\n)OPTION_[ABC]:\s*([^\n]+)/g), (match) => match[1].trim());
  const rueckfrage = frage && optionen.length >= 2 ? { frage, optionen } : undefined;
  return {
    nachricht: { role: "assistant", content, ...(rueckfrage ? { rueckfrage } : {}) } satisfies Nachricht,
    aktualisieren: !rueckfrage && raw.includes(KATALOG_MARKER),
  };
}

export interface BeratungOptionen {
  melde?: (aktion: "beratung" | "katalog") => void;
}

// Callers submit intentions. This module owns the conversation and request ordering.
export function createBeratung(transport: BeratungTransport, optionen: BeratungOptionen = {}) {
  let bewertungId: string | undefined;
  let stand = leererStand();
  let kontext: BeratungKontext | null = null;
  let enabled = false;
  let gestartet = false;
  let revision = 0;
  let katalogRequest = 0;
  let katalogController: AbortController | null = null;
  let refreshPending = false;
  let antwortenSeitKatalog = 0;
  const controllers = new Set<AbortController>();
  const listeners = new Set<() => void>();
  const fehlgeschlageneErklaerungen = new Set<Kategorie>();

  function publish(update: Partial<BeratungStand>) {
    stand = { ...stand, ...update };
    listeners.forEach((listener) => listener());
  }

  function controller() {
    const c = new AbortController();
    controllers.add(c);
    return c;
  }

  function cancel() {
    revision++;
    katalogRequest++;
    controllers.forEach((c) => c.abort());
    controllers.clear();
    katalogController = null;
    refreshPending = false;
    antwortenSeitKatalog = 0;
    publish({ materialAuftrag: null, materialFehler: null, chatLaed: false, streamContent: null, katalogLoading: false, erklaerungLaed: {} });
  }

  function dokumentTexte() {
    return stand.dokumente.length ? stand.dokumente.map(d => d.text) : undefined;
  }

  function gleicherKontext(value: BeratungKontext) {
    if (!kontext) return false;
    return kontext.orgName === value.orgName && kontext.orgTyp === value.orgTyp && kontext.vorgaben === value.vorgaben
      && kontext.funktion === value.funktion && kontext.positionFachbereich === value.positionFachbereich
      && kontext.ebene === value.ebene
      && Object.keys(kontext.antworten).length === Object.keys(value.antworten).length
      && Object.entries(value.antworten).every(([id, antwort]) => kontext!.antworten[id] === antwort);
  }

  function ladeErklaerungen() {
    if (!enabled || !kontext) return;
    const ergebnis = berechneScore(kontext.antworten, kontext.ebene);
    for (const kat of Object.keys(ergebnis.kategorieScores) as Kategorie[]) {
      if (ergebnis.kategorieScores[kat].beantwortet > 0 && (!stand.erklaerungen[kat] || fehlgeschlageneErklaerungen.has(kat)) && !stand.erklaerungLaed[kat]) void ladeErklaerung(kat);
    }
  }

  async function ladeErklaerung(kategorie: Kategorie) {
    if (!enabled || !kontext) return;
    const current = revision;
    const c = controller();
    publish({ erklaerungLaed: { ...stand.erklaerungLaed, [kategorie]: true } });
    try {
      const text = await transport.erklaerung(kontext, kategorie, c.signal);
      if (current === revision) {
        fehlgeschlageneErklaerungen.delete(kategorie);
        publish({ erklaerungen: { ...stand.erklaerungen, [kategorie]: text } });
      }
    } catch {
      if (current === revision) {
        fehlgeschlageneErklaerungen.add(kategorie);
        publish({ erklaerungen: { ...stand.erklaerungen, [kategorie]: "KI-Einschätzung ist derzeit nicht verfügbar." } });
      }
    } finally {
      controllers.delete(c);
      if (current === revision) publish({ erklaerungLaed: { ...stand.erklaerungLaed, [kategorie]: false } });
    }
  }

  // Material belongs to the exact measure and role at request time. A refresh
  // may move that version to the archive, but cannot overwrite it.
  async function erstelleMaterial(auftrag: MaterialAuftrag) {
    const { massnahme, art, teamgroesse } = auftrag;
    const basis = kontext;
    if (!enabled || !basis || stand.materialAuftrag || !stand.katalog?.massnahmen.includes(massnahme)) return;
    const alt = stand.material.find(m => materialPasst(m, massnahme, basis));
    if (alt?.[art]) return;
    const current = revision;
    const c = controller();
    publish({ materialAuftrag: auftrag, materialFehler: null });
    try {
      const verlauf = stand.messages.filter(m => !m.error && !m.unvollstaendig);
      const daten = await transport.umsetzung(basis, verlauf, auftrag, c.signal);
      if (current !== revision) return;
      const neu = materialSchema.parse({ ...alt, massnahme, kontext: basis, [art]: daten,
        teamgroesse: art === "plan" ? teamgroesse : alt?.teamgroesse });
      if (!neu[art]) throw new Error("Arbeitsmaterial fehlt");
      publish({ material: [neu, ...stand.material.filter(m => m !== alt)] });
    } catch {
      if (current === revision) publish({ materialFehler: "Erstellung fehlgeschlagen. Bitte versuchen Sie es erneut." });
    } finally {
      controllers.delete(c);
      if (current === revision) publish({ materialAuftrag: null });
    }
  }

  async function refreshKatalog() {
    if (!enabled || !kontext) return;
    if (stand.chatLaed) {
      refreshPending = true;
      return;
    }
    // Without an assessment, wait for a real user turn and the first advice on it.
    // The automatic introduction and clarification questions alone are not evidence.
    if (!stand.katalog && !Object.keys(kontext.antworten).length) {
      const letzte = stand.messages.at(-1);
      if (letzte?.role !== "assistant" || letzte.error || letzte.rueckfrage || letzte.unvollstaendig
        || !stand.messages.some((m, i) => i > 0 && m.role === "user")) return;
    }
    // A refresh queued for an incomplete reply stays queued; this one uses the complete part only.
    if (fortsetzbareAntwort(stand.messages) < 0) refreshPending = false;
    antwortenSeitKatalog = 0;
    katalogController?.abort();
    const c = controller();
    katalogController = c;
    const current = revision;
    const request = ++katalogRequest;
    const isCurrent = () => current === revision && request === katalogRequest;
    publish({ katalogLoading: true, katalogError: null });
    try {
      // An incomplete reply is left out; a refresh it asked for runs once it is complete.
      const messages = stand.messages.filter((m) => !m.error && !m.unvollstaendig);
      let katalog!: ReturnType<typeof leseKatalog>;
      const delays = [2000, 4000, 8000];
      let lastError: unknown;
      let success = false;
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        if (!isCurrent() || c.signal.aborted) return;
        try {
          katalog = leseKatalog(await transport.katalog(kontext, messages, c.signal, stand.katalog, bewertungId, dokumentTexte()), "ki");
          success = true;
          break;
        } catch (e) {
          lastError = e;
          if (attempt < delays.length && !c.signal.aborted) {
            await new Promise((r) => setTimeout(r, delays[attempt]));
          }
        }
      }
      if (!success) throw lastError;
      if (isCurrent()) {
        const neu = !stand.katalog;
        // A pin can be set or released while this request is in flight.
        publish({ katalog: mitFixierten(katalog, stand.katalog), katalogRevision: stand.katalogRevision + 1 });
        if (neu) optionen.melde?.("katalog");
      }
    } catch {
      if (isCurrent()) publish({ katalogError: "Der Maßnahmenkatalog konnte nicht erstellt werden. Bitte später erneut versuchen." });
    } finally {
      controllers.delete(c);
      if (isCurrent()) {
        katalogController = null;
        publish({ katalogLoading: false });
      }
    }
  }

  /**
   * Requests the reply to `bisher`, which ends with the user turn, and commits it after `bisher`.
   * With `unvollstaendig`, the incomplete reply to that turn is continued: the new text is
   * appended to it. An incomplete reply does not refresh the catalogue; a pending refresh waits
   * for the complete reply.
   */
  async function antworte(bisher: Nachricht[], unvollstaendig?: Nachricht) {
    if (!enabled || !kontext || stand.chatLaed || bisher.at(-1)?.role !== "user") return;
    const current = revision;
    const c = controller();
    // Without a complete word there is nothing to continue from; the turn is answered again.
    const basis = unvollstaendig ? bisZumLetztenWort(unvollstaendig.content.replaceAll(KATALOG_MARKER, "")) : "";
    // A refresh the incomplete reply asked for outlasts trimming, further interruptions and reloads.
    const verlangt = Boolean(unvollstaendig?.content.includes(KATALOG_MARKER));
    const verlauf = bisher.filter((m) => !m.error);
    if (basis) verlauf.push({ role: "assistant", content: basis.trimEnd() }, { role: "user", content: FORTSETZUNG });
    // A pending catalogue from a prior turn belongs to the older conversation — abort and re-request.
    // But when the catalogue was started alongside the first user message,
    // let it run: both the initial chat and the initial catalogue should complete in parallel.
    const abortKatalog = stand.katalogLoading && bisher.length > 1;
    if (abortKatalog) {
      katalogController?.abort();
      katalogRequest++;
      refreshPending = true;
    }
    // The incomplete reply stays until the attempt brings new text, so a failed attempt can be retried.
    publish({ messages: unvollstaendig ? [...bisher, unvollstaendig] : bisher, chatLaed: true, streamContent: null, ...(abortKatalog ? { katalogLoading: false } : {}) });
    let aktualisieren = false;
    try {
      const antwort = await transport.chat(
        kontext,
        verlauf,
        c.signal,
        (partial) => { if (current === revision) publish({ streamContent: sichtbarerStream(aufGrenze(fortgesetzt(basis, partial))) }); },
        bewertungId, dokumentTexte(),
      );
      if (current !== revision) return;
      if (!antwort.text.trim()) throw new Error("Leere Beratungsantwort");
      const ganz = fortgesetzt(basis, antwort.text);
      const text = aufGrenze(ganz);
      let nachricht: Nachricht;
      if (antwort.vollstaendig && text === ganz) {
        ({ nachricht, aktualisieren } = interpretiereAntwort(text));
        if (!nachricht.rueckfrage) antwortenSeitKatalog++;
        const ersterKatalog = !stand.katalog && !Object.keys(kontext.antworten).length && !nachricht.rueckfrage;
        aktualisieren ||= ersterKatalog || verlangt || antwortenSeitKatalog >= ANTWORTEN_BIS_AKTUALISIERUNG;
      } else {
        // A requested or postponed refresh is kept as a trailing marker, so it outlasts a reload.
        // The marker is kept without a space, so trimming to the last word still drops a cut-off word.
        const content = (verlangt || refreshPending) && !text.includes(KATALOG_MARKER) ? text + KATALOG_MARKER : text;
        nachricht = { role: "assistant", content, unvollstaendig: true };
        // A refresh this reply asks for waits for the complete reply, like a postponed one.
        if (content.includes(KATALOG_MARKER)) refreshPending = true;
      }
      publish({ messages: [...bisher, nachricht], streamContent: null });
    } catch {
      if (current === revision) publish({ messages: [...stand.messages, { role: "assistant", content: "KI-Beratung ist derzeit nicht verfügbar. Bitte später erneut versuchen.", error: true }], streamContent: null });
    } finally {
      controllers.delete(c);
      if (current === revision) {
        publish({ chatLaed: false });
        // Refreshes wait while the last reply is incomplete, also after a failed continuation.
        if (fortsetzbareAntwort(stand.messages) < 0 && (aktualisieren || refreshPending)) await refreshKatalog();
      }
    }
  }

  async function sendMessage(text: string, katalogFeedback = false) {
    const content = text.trim();
    if (!content || stand.chatLaed) return;
    if (katalogFeedback && stand.katalog) refreshPending = true;
    await antworte([...stand.messages, { role: "user", content }]);
  }

  /** Continues the last reply if it is incomplete; error notices after it are dropped. */
  async function fortsetzen() {
    const i = fortsetzbareAntwort(stand.messages);
    if (i >= 0) await antworte(stand.messages.slice(0, i), stand.messages[i]);
  }

  return {
    getSnapshot: () => stand,
    setzeDokumente(dokumente: Dokument[]) {
      if (stand.katalogLoading) {
        katalogController?.abort();
        katalogRequest++;
      }
      publish({ dokumente, katalogLoading: false });
    },
    setBewertungId(id: string | null) { bewertungId = id ?? undefined; },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setKontext(value: BeratungKontext, aiEnabled: boolean) {
      cancel();
      fehlgeschlageneErklaerungen.clear();
      kontext = { ...value, antworten: { ...value.antworten } };
      enabled = aiEnabled && value.kiAnbieter !== null;
      gestartet = false;
      stand = leererStand();
      publish({});
      ladeErklaerungen();
    },
    wechsleFixierung(massnahme: Massnahme) {
      const { katalog } = stand;
      if (!katalog?.massnahmen.includes(massnahme)) return;
      const karte = { ...massnahme };
      if (karte.fixiert) delete karte.fixiert;
      else karte.fixiert = true;
      publish({ katalog: { ...katalog, massnahmen: katalog.massnahmen.map((m) => m === massnahme ? karte : m) } });
    },
    verwerfeAuswertung() {
      cancel();
      fehlgeschlageneErklaerungen.clear();
      publish({ katalog: nurFixierte(stand.katalog), katalogError: null, erklaerungen: {} });
    },
    aktualisiereKontext(value: BeratungKontext, aiEnabled: boolean) {
      if (gleicherKontext(value)) {
        // Switching keeps the conversation and the last accepted catalogue. Explanations
        // belong to one provider only. Late chunks and retries must die with the old revision.
        if (kontext?.kiAnbieter !== value.kiAnbieter) {
          cancel();
          kontext = { ...value, antworten: { ...value.antworten } };
          fehlgeschlageneErklaerungen.clear();
          publish({ dokumente: [], erklaerungen: {}, katalogError: null });
        } else if (enabled && !aiEnabled) cancel();
        enabled = aiEnabled && value.kiAnbieter !== null;
        ladeErklaerungen();
        if (gestartet && (!stand.katalog || stand.katalog.nurFixierte) && !stand.katalogLoading && !stand.katalogError) void refreshKatalog();
        return;
      }
      const messages = stand.messages;
      const dokumente = kontext?.kiAnbieter === value.kiAnbieter ? stand.dokumente : [];
      cancel();
      fehlgeschlageneErklaerungen.clear();
      kontext = { ...value, antworten: { ...value.antworten } };
      enabled = aiEnabled && value.kiAnbieter !== null;
      // Preserve the conversation, but discard output derived from older answers.
      stand = { ...leererStand(), material: stand.material, messages, dokumente, katalog: nurFixierte(stand.katalog) };
      publish({});
      ladeErklaerungen();
      if (gestartet) void refreshKatalog();
    },
    restoreKontext(value: BeratungKontext, savedMessages: Nachricht[], savedKatalog: Katalog | null, aiEnabled: boolean, material: Material[] = []) {
      cancel();
      fehlgeschlageneErklaerungen.clear();
      kontext = { ...value, antworten: { ...value.antworten } };
      enabled = aiEnabled && value.kiAnbieter !== null;
      // A restored conversation must not get a second introduction; an assessment
      // restored before advice began can still start it.
      gestartet = savedMessages.length > 0;
      stand = { ...leererStand(), material, messages: savedMessages, katalog: savedKatalog };
      // A refresh an incomplete reply asked for still waits for the next complete reply.
      const offen = fortsetzbareAntwort(savedMessages);
      refreshPending = offen >= 0 && savedMessages[offen].content.includes(KATALOG_MARKER);
      publish({});
      ladeErklaerungen();
      if (gestartet && (!savedKatalog || savedKatalog.nurFixierte)) void refreshKatalog();
    },
    start() {
      if (!enabled || !kontext) return;
      if (gestartet) {
        // Resume an unanswered turn without adding another user introduction.
        void antworte(stand.messages);
        if (!stand.katalog && stand.katalogError) void refreshKatalog();
        return;
      }
      gestartet = true;
      optionen.melde?.("beratung");
      // No article before the name, which may be "Flensburg, Stadt" or "Landkreis Harburg", and no
      // invented role when the field is blank.
      const funktion = kontext.funktion.trim();
      const bereich = kontext.positionFachbereich.trim();
      const person = funktion ? `Ich bin ${funktion}${bereich ? ` im Bereich ${bereich}` : ""}. ` : bereich ? `Ich arbeite im Bereich ${bereich}. ` : "";
      const ebeneLabel = EBENEN[kontext.ebene].label;
      const mitAntworten = Object.keys(kontext.antworten).length > 0;
      if (mitAntworten) void refreshKatalog(); // parallel to the introduction
      const ebene = mitAntworten ? `Ich bewerte die Ebene: ${ebeneLabel}.` : `Es geht um die Ebene: ${ebeneLabel}.`;
      void sendMessage(`${person}Meine Kommune: ${kontext.orgName}. ${ebene} Ich möchte jetzt mit der Beratung starten.`);
    },
    sendMessage,
    erstelleMaterial,
    fortsetzen,
    refreshKatalog,
    cancel,
  };
}
