"use client";

import { useId, useRef, useState } from "react";
import { anbieterLabel, type KiAnbieter, type KiOption } from "@/lib/ki-auswahl";

interface Props {
  optionen: KiOption[];
  anbieter: KiAnbieter | null;
  serverort: string | null;
  bestaetigen: boolean;
  konten: boolean;
  kompakt?: boolean;
  onWechsel: (id: KiAnbieter | null) => void;
}

function hinweis(option: KiOption) {
  if (option.id === "anthropic") return "Mit Websuche, außer bei angehängten Dokumenten. Verarbeitung weltweit möglich.";
  if (option.id === "mistral") return "Ohne Websuche. Dienstleister können Daten auch außerhalb der Speicherregion verarbeiten.";
  return "Ohne Websuche.";
}

export function KiAuswahl({ optionen, anbieter, serverort, bestaetigen, konten, kompakt, onWechsel }: Props) {
  const [ziel, setZiel] = useState<KiOption | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  if (!optionen.length) return null;
  const aktiv = optionen.find((o) => o.id === anbieter);
  const server = serverort ? `Server in ${serverort}` : "Server";
  const weg = (o: KiOption) => `${server} → ${o.name}${o.speicherort ? ` (Speicherort ${o.speicherort})` : ""}`;

  function waehlen(wert: string) {
    const neu = optionen.find((o) => o.id === wert);
    if (!neu || !bestaetigen) {
      onWechsel(neu?.id ?? null);
      return;
    }
    setZiel(neu);
    dialog.current?.showModal();
  }

  return (
    <div style={{ color: "#fff", marginBottom: kompakt ? "8px" : "16px" }}>
      <label style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 12px", fontSize: kompakt ? "12px" : "14px", fontWeight: 600 }}>
        KI-Anbieter
        <select value={anbieter ?? ""} onChange={(e) => waehlen(e.target.value)} aria-describedby={id}
          style={{ colorScheme: "dark", backgroundColor: "#142467", color: "#fff", border: "1px solid rgba(255,255,255,0.38)", borderRadius: "6px", cursor: "pointer", padding: kompakt ? "6px 9px" : "10px 12px", fontWeight: 500, maxWidth: "100%", flex: kompakt ? undefined : "1 1 190px" }}>
          {optionen.map((option) => <option key={option.id} value={option.id}>{anbieterLabel(option)}</option>)}
          <option value="">Ohne KI</option>
        </select>
      </label>
      <p id={id} role="status" style={{ fontSize: "12px", lineHeight: 1.5, color: "#d1d7f0", margin: "6px 0 0" }}>
        {aktiv ? <><span style={{ color: "#82e4c9" }}>{weg(aktiv)}.</span>{" "}{hinweis(aktiv)}</> :
          <>{serverort && `${server}. `}Solange die KI ausgeschaltet ist, senden wir keine Daten an KI-Anbieter.</>}
      </p>
      <dialog className="ki-wechsel" ref={dialog} aria-labelledby={`${id}-titel`} style={{ margin: "auto", padding: "24px", width: "min(420px, 90vw)", border: "1px solid #5366ad", borderRadius: "12px", color: "#fff", background: "#00115a", fontSize: "14px", lineHeight: 1.6 }}>
        <h2 id={`${id}-titel`} style={{ fontSize: "18px", fontWeight: 600 }}>KI-Anbieter wechseln?</h2>
        {ziel && <>
          <p style={{ marginTop: "10px", color: "#82e4c9" }}>{weg(ziel)}. {hinweis(ziel)}</p>
          <p style={{ margin: "12px 0 20px" }}>
            Nach dem Wechsel kann {ziel.name} Ihre Angaben zur Verwaltung, Ihre Antworten, den bisherigen Gesprächsverlauf und bisherige Maßnahmen mit ihren Fixierungen erhalten.
            {konten && " Dazu gehören Titel und Status ausgewählter Maßnahmen. Notizen bleiben im Konto."}
            {" "}Anhänge werden entfernt. Frühere Antworten und Kataloge können Auszüge enthalten. Der Wechsel löscht keine bereits übermittelten Daten.
          </p>
        </>}
        <form method="dialog" style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: "12px" }}>
          <button type="submit" className="btn-ghost" style={{ color: "#fff", cursor: "pointer", padding: "8px" }}>× Abbrechen</button>
          <button type="submit" className="btn-primary" style={{ background: "#64d2b4", color: "#00115a", padding: "8px 12px", borderRadius: "4px", cursor: "pointer" }}
            onClick={() => { if (ziel) onWechsel(ziel.id); }}>Zu {ziel?.name} wechseln →</button>
        </form>
      </dialog>
    </div>
  );
}
