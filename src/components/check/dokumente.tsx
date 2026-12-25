import { useId, useRef, useState } from "react";
import { SummaryText, Symbol } from "./symbol";
import { dokumentTexte, MAX_DATEIEN, MAX_MIB, MAX_ZEICHEN, type Dokument } from "@/lib/dokumente";

export function Dokumente({ anbieter, dokumente, setzen, gesperrt }: {
  anbieter: string; dokumente: Dokument[]; setzen: (d: Dokument[]) => void; gesperrt: boolean;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const leseId = useRef(0);
  const [liest, setLiest] = useState(false);
  const [fehler, setFehler] = useState("");

  async function lesen(datei: File) {
    setFehler("");
    const auftrag = ++leseId.current;
    setLiest(true);
    try {
      const { leseDokument } = await import("./dokument-lesen");
      const neu = [...dokumente, await leseDokument(datei)];
      if (!dokumentTexte.safeParse(neu.map(d => d.text)).success) throw new Error("Zu viel Text. Bitte wählen Sie einen kürzeren Auszug.");
      // Closing, navigating or changing providers discards an unfinished read.
      if (auftrag === leseId.current && dialog.current?.open) setzen(neu);
    } catch (e) {
      if (auftrag === leseId.current) setFehler(e instanceof Error ? e.message : "Datei konnte nicht gelesen werden.");
    } finally { if (auftrag === leseId.current) setLiest(false); }
  }

  return (
    <div style={{ fontSize: 13, color: "#fff", marginBlock: 8 }}>
      <button type="button" className="btn-text" style={{ color: "#82e4c9", cursor: "pointer", textDecoration: "underline" }}
        onClick={() => dialog.current?.showModal()}>
        {dokumente.length ? <><Symbol name="bearbeiten" /> Dokumente verwalten ({dokumente.length}) · Aktiv für Chat und Katalog</> : "+ Dokument einbeziehen"}
      </button>
      <dialog ref={dialog} aria-labelledby={id} className="ki-wechsel" onClose={() => { leseId.current++; setFehler(""); setLiest(false); }}
        style={{ margin: "auto", padding: 22, width: "min(480px, 92vw)", border: "1px solid #5366ad", borderRadius: 12, background: "#00115a", color: "white", lineHeight: 1.55 }}>
        <h2 id={id} style={{ fontWeight: 700, fontSize: 18 }}>Dokumente für die Beratung</h2>
        <p style={{ marginBlock: 12 }}>Die Datei bleibt auf Ihrem Gerät. Ab der nächsten Anfrage erhält <strong>{anbieter}</strong> den erkannten Text für Chat und Katalog. Die Websuche bleibt dabei aus. Bitte nur freigegebene Inhalte ohne personenbezogene Daten verwenden.</p>
        <p>Der Text bleibt hier nur im Arbeitsspeicher, bis Sie ihn entfernen, die Seite neu laden, schließen oder den Anbieter wechseln. Gespeicherte Antworten und Kataloge können Inhalte daraus wiedergeben.</p>
        <p style={{ color: "#ccd6f4", marginBlock: 12 }}>PDF mit Text, DOCX oder TXT · bis {MAX_DATEIEN} Dateien mit je {MAX_MIB} MB und zusammen {MAX_ZEICHEN.toLocaleString("de-DE")} Zeichen.</p>
        {dokumente.map((d, i) => (
          <div key={i} style={{ paddingBlock: 10, borderTop: "1px solid #5366ad", overflowWrap: "anywhere" }}>
            <strong>{i + 1}. {d.name}</strong> · {d.text.length} Zeichen
            <button type="button" className="btn-text" disabled={gesperrt || liest} style={{ color: "#82e4c9", marginLeft: 12, cursor: "pointer" }}
              onClick={() => setzen(dokumente.filter((_, n) => n !== i))}>× Entfernen</button>
            <details className="group">
              <summary style={{ cursor: "pointer", color: "#82e4c9" }}>Erkannten Text prüfen <SummaryText /></summary>
              <p style={{ maxHeight: 180, overflowY: "auto", whiteSpace: "pre-wrap" }}>{d.text}</p>
            </details>
          </div>
        ))}
        {gesperrt ? <p>Bitte warten Sie, bis die Antwort vollständig ist.</p> : dokumente.length < MAX_DATEIEN && (
          <label style={{ display: "block", marginBlock: 10 }}>Datei auswählen
            <input type="file" accept=".pdf,.docx,.txt" disabled={liest} style={{ display: "block", width: "100%", marginTop: 6 }}
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void lesen(f);
              }} />
          </label>
        )}
        {liest && <p role="status">Text wird gelesen …</p>}
        {fehler && <p role="alert" style={{ color: "#ffd495" }}>{fehler}</p>}
        <button type="button" className="btn-primary" style={{ marginTop: 12, padding: "8px 14px", background: "#64d2b4", color: "#00115a", borderRadius: 4, cursor: "pointer" }}
          onClick={() => dialog.current?.close()}>{liest ? "× Abbrechen" : "← Zurück zum Chat"}</button>
      </dialog>
    </div>
  );
}
