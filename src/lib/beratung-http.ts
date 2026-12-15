import { massnahmeSchema } from "./umsetzung";
import { waehleKiVerlauf } from "./ki-verlauf";
import type { BeratungTransport, BeratungKontext, Nachricht } from "./beratung";

/**
 * A streamed chat reply ends with this character and how the provider ended it: `vollstaendig`,
 * or `abgeschnitten` at the output limit. A stream without it broke off, so its text is
 * incomplete as well. The server removes the character from the reply text.
 */
export const CHAT_ENDE = "\0";

function headers(kiAnbieter: BeratungKontext["kiAnbieter"]) {
  if (!kiAnbieter) throw new Error("KI ist ausgeschaltet.");
  return { "Content-Type": "application/json", "X-KI-Anbieter": kiAnbieter };
}

async function post(url: string, body: object, signal: AbortSignal, kiAnbieter: BeratungKontext["kiAnbieter"]): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: "POST", headers: headers(kiAnbieter), body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error("KI-Beratung ist derzeit nicht verfügbar.");
  const data: unknown = await res.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Ungültige KI-Antwort");
  return data as Record<string, unknown>;
}

function payload(kontext: Omit<BeratungKontext, "kiAnbieter">, messages: Nachricht[]) {
  return { ...kontext, assessment: { antworten: kontext.antworten, ebene: kontext.ebene }, messages: waehleKiVerlauf(messages) };
}

export const beratungHttp: BeratungTransport = {
  async umsetzung({ kiAnbieter, funktion, positionFachbereich, ebene }, messages, { art, massnahme, teamgroesse }, signal) {
    const body = art === "vorlage" ? { art, thema: massnahme.titel, bereich: massnahme.bereich }
      : { art, massnahme: massnahmeSchema.parse(massnahme), funktion, positionFachbereich, ebene, teamgroesse, verlauf: waehleKiVerlauf(messages) };
    return post("/api/umsetzung", body, signal, kiAnbieter);
  },
  async erklaerung({ kiAnbieter, ...kontext }, kategorie, signal) {
    const data = await post("/api/erklaerung", { ...kontext, kategorie }, signal, kiAnbieter);
    if (typeof data.erklaerung !== "string" || !data.erklaerung.trim()) throw new Error("Leere Einschätzung");
    return data.erklaerung;
  },
  async chat({ kiAnbieter, ...kontext }, messages, signal, onChunk, bewertungId, dokumente) {
    const res = await fetch("/api/chat", { method: "POST", headers: headers(kiAnbieter), body: JSON.stringify({ ...payload(kontext, messages), bewertungId, dokumente }), signal });
    if (!res.ok) throw new Error("KI-Beratung ist derzeit nicht verfügbar.");
    const reader = res.body?.getReader();
    if (!reader) throw new Error("Kein Stream");
    const dec = new TextDecoder();
    let full = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += dec.decode(value, { stream: true });
        onChunk(full.split(CHAT_ENDE)[0]);
      }
    } catch (error) {
      // A broken connection keeps the text received so far as an incomplete reply.
      if (signal.aborted) throw error;
    }
    const [text, ende] = full.split(CHAT_ENDE);
    return { text, vollstaendig: ende === "vollstaendig" };
  },
  async katalog({ kiAnbieter, ...kontext }, messages, signal, bisherigerKatalog, bewertungId, dokumente) {
    const { messages: chatHistory, ...body } = payload(kontext, messages);
    return post("/api/katalog", { ...body, bewertungId, dokumente, chatHistory, bisherigerKatalog, nurAktualisieren: bisherigerKatalog !== null }, signal, kiAnbieter);
  },
};
