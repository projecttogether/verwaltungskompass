"use client";

import { useEffect, useRef, useState } from "react";
import { kontoBrowser, KontoAnfrageFehler, formatiereDatumZeit } from "@/lib/konto-browser";
import { STATUS, MAX_NOTIZ, type Fortschritt, type Status, type Aenderung } from "@/lib/fortschritt";
import { Symbol } from "@/components/check/symbol";
import * as stil from "./stil";

type Bearbeitung = { massnahme: Fortschritt["massnahme"]; bisher?: Fortschritt };

/** Load private notes only in the open catalogue or when expanding a member's assessment. */
export function useFortschritt(id: string | null, vorAuswahl?: () => Promise<void>, geaendert?: (liste: Fortschritt[]) => void) {
  const [daten, setDaten] = useState<{ id: string; liste: Fortschritt[] | null }>();
  const [bearbeitung, setBearbeitung] = useState<Bearbeitung>();
  useEffect(() => {
    if (!id) return;
    let aktiv = true;
    kontoBrowser.fortschritt(id).then(
      (liste) => { if (aktiv) setDaten({ id, liste }); },
      () => { if (aktiv) setDaten({ id, liste: null }); },
    );
    return () => { aktiv = false; };
  }, [id]);

  const liste = daten?.id === id ? daten.liste : undefined;
  async function speichern(aenderung: Aenderung) {
    if (!id) return;
    if ("massnahme" in aenderung) await vorAuswahl?.();
    const neu = await kontoBrowser.fortschritt(id, aenderung);
    setDaten({ id, liste: neu });
    geaendert?.(neu);
    setBearbeitung(undefined);
  }
  return {
    liste,
    bearbeiten: setBearbeitung,
    hinweis: id && !liste && (
      <p role="status" style={{ fontSize: "13px" }}>
        {liste === null ? "Fortschritt konnte nicht geladen werden. Bitte laden Sie die Seite neu." : "Fortschritt wird geladen…"}
      </p>
    ),
    dialog: liste && bearbeitung && (
      <FortschrittDialog {...bearbeitung} speichern={speichern} schliessen={() => setBearbeitung(undefined)} />
    ),
  };
}

function FortschrittDialog({ massnahme, bisher, speichern, schliessen }: Bearbeitung & {
  speichern: (aenderung: Aenderung) => Promise<void>;
  schliessen: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<Status>(bisher?.status ?? "geplant");
  const [notiz, setNotiz] = useState(bisher?.notiz ?? "");
  const [entfernen, setEntfernen] = useState(false);
  const [aktiv, setAktiv] = useState(false);
  const [fehler, setFehler] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function senden(e: React.FormEvent) {
    e.preventDefault();
    setAktiv(true);
    setFehler("");
    try {
      if (!bisher) await speichern({ massnahme, status, notiz });
      else if (entfernen) await speichern({ fassung: bisher.fassung, entfernen: true });
      else await speichern({ fassung: bisher.fassung, status, notiz });
    } catch (error) {
      setFehler(error instanceof KontoAnfrageFehler ? error.message : "Speichern fehlgeschlagen. Bitte versuchen Sie es erneut.");
      setAktiv(false);
    }
  }

  return (
    <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); if (!aktiv) schliessen(); }} aria-labelledby="massnahme-titel"
      className="backdrop:bg-black/50" style={{ margin: "auto", width: "min(460px, 92vw)", maxHeight: "90dvh", padding: "22px", borderRadius: "10px", color: stil.farben.blau, overflowWrap: "anywhere" }}>
      <h2 id="massnahme-titel" style={{ fontSize: "18px", fontWeight: 700 }}>{massnahme.titel}</h2>
      <form onSubmit={senden} style={{ display: "grid", gap: "14px", marginTop: "12px" }}>
        {entfernen ? <p style={stil.text}>Diese Maßnahme einschließlich Ihrer Notiz aus Ihrer Auswahl entfernen?</p> : (
          <>
            <p style={{ ...stil.text, maxHeight: "20dvh", overflowY: "auto" }}>{massnahme.beschreibung}</p>
            <label style={stil.label}>Status
              <select value={status} onChange={(e) => setStatus(e.target.value as Status)} disabled={aktiv}
                className="mt-1 block w-full rounded border border-slate-400 bg-white p-2 font-normal">
                {Object.entries(STATUS).map(([wert, label]) => <option key={wert} value={wert}>{label}</option>)}
              </select>
            </label>
            <label style={stil.label}>Notiz (optional, max. {MAX_NOTIZ} Zeichen)
              <textarea value={notiz} onChange={(e) => setNotiz(e.target.value)} maxLength={MAX_NOTIZ} rows={3} disabled={aktiv}
                className="mt-1 block w-full rounded border border-slate-400 p-2 font-normal" />
            </label>
            <p style={{ fontSize: "13px" }}>Bei der nächsten KI-Beratung zu dieser Bewertung erhält der Anbieter Titel und Status. Ihre Notiz bleibt im Konto.</p>
          </>
        )}
        {fehler && <p role="alert" style={{ color: "#b91c1c", fontSize: "14px" }}>{fehler}</p>}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="submit" className="btn-primary" style={stil.knopfPrimaer} disabled={aktiv}>
            {aktiv ? "Wird gespeichert…" : entfernen ? "− Ja, entfernen" : <><Symbol name="haken" /> Fortschritt speichern</>}
          </button>
          <button type="button" onClick={schliessen} disabled={aktiv}>× Abbrechen</button>
          {bisher && !entfernen && <button type="button" onClick={() => setEntfernen(true)} disabled={aktiv} className="text-red-700 underline">− Aus Auswahl entfernen</button>}
        </div>
      </form>
    </dialog>
  );
}

export function Fortschrittsliste({ id, geaendert }: { id: string; geaendert: (liste: Fortschritt[]) => void }) {
  const { liste, hinweis, bearbeiten, dialog } = useFortschritt(id, undefined, geaendert);
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      {hinweis}
      {liste?.length === 0 && <p style={stil.klein}>Keine Maßnahmen ausgewählt.</p>}
      {liste?.map((f) => (
        <div key={f.fassung} className="mt-3 border-t border-white/15 pt-3">
          <p style={stil.text}><strong>{f.massnahme.titel}</strong> · {STATUS[f.status]}</p>
          <p style={stil.klein}>{f.massnahme.kommune} · {f.massnahme.bereich} · {formatiereDatumZeit(f.aktualisiertAm)}</p>
          {f.notiz && <p style={{ ...stil.text, whiteSpace: "pre-wrap", marginTop: "4px" }}>{f.notiz}</p>}
          <button type="button" onClick={() => bearbeiten({ massnahme: f.massnahme, bisher: f })} style={stil.textLink}><Symbol name="bearbeiten" /> Status und Notiz bearbeiten</button>
        </div>
      ))}
      {dialog}
    </div>
  );
}
