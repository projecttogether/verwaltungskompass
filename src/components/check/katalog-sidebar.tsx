"use client";

import { Arbeitsmaterial, MaterialArchiv, Zeitplan, type MaterialProps } from "./umsetzung";
import { materialPasst } from "@/lib/umsetzung";
import { Symbol, AufklappText } from "./symbol";
import { useEffect, useState } from "react";
import { KatalogQuellen } from "@/components/katalog-quellen";
import { Pruefhinweise } from "@/components/pruefhinweise";
import { HINWEIS_FUSSNOTE } from "@/lib/pruefhinweise";
import { useFortschritt } from "@/components/konto/fortschritt";
import type { BewertungKontext } from "@/lib/bewertung";
import { auswahl, gleicheMassnahme, passtZumKontext, STATUS } from "@/lib/fortschritt";

const GEDANKEN = [
  "Lese Ihre Angaben …",
  "Identifiziere Stärken und Entwicklungsfelder …",
  "Prüfe Handlungsspielräume Ihrer Verwaltung …",
  "Priorisiere Maßnahmen nach Wirkungshebel …",
  "Unterscheide eigen umsetzbare von externen Maßnahmen …",
  "Schätze Aufwand und Realisierbarkeit ein …",
  "Formuliere konkrete Handlungsempfehlungen …",
  "Prüfe passende Quellen für die Maßnahmen …",
  "Verteile Maßnahmen auf die Modernisierungsbereiche …",
  "Überprüfe Vollständigkeit und Stimmigkeit …",
  "Finalisiere den Katalog …",
];
import { ausblickFolgen, gruppiereKatalog, mitHinweisen, type Katalog, type Massnahme } from "@/lib/massnahmenkatalog";

const GRUPPEN_FARBEN = {
  "eigen-niedrig": { bg: "#f0fdf4", border: "#bbf7d0", badge: "#dcfce7", badgeText: "#166534" },
  "eigen-hoch": { bg: "#eff6ff", border: "#bfdbfe", badge: "#dbeafe", badgeText: "#1e40af" },
  "fremd-niedrig": { bg: "#fffbeb", border: "#fde68a", badge: "#fef3c7", badgeText: "#92400e" },
  "fremd-hoch": { bg: "#fff7ed", border: "#fed7aa", badge: "#ffedd5", badgeText: "#9a3412" },
};

function KatalogLadeanzeige() {
  const [gedankeIdx, setGedankeIdx] = useState(0);
  const [gedankeFade, setGedankeFade] = useState(true);
  useEffect(() => {
    let index = 0;
    let fadeTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      if (index >= GEDANKEN.length - 1) { clearInterval(timer); return; }
      setGedankeFade(false);
      fadeTimer = setTimeout(() => {
        setGedankeIdx(++index);
        setGedankeFade(true);
      }, 900);
    }, 3000);
    return () => { clearInterval(timer); clearTimeout(fadeTimer); };
  }, []);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "32px", textAlign: "center" }}>
      <div style={{ display: "flex", gap: "6px", alignItems: "center", marginBottom: "18px" }}>
        {[0, 1, 2].map((i) => (
          <svg key={i} width="14" height="16" viewBox="0 0 14 16" fill="none" style={{ animation: `hexBounce 1.2s ease-in-out infinite ${i * 0.18}s` }}>
            <path d="M7 0.5 L13.06 3.75 L13.06 10.25 L7 13.5 L0.94 10.25 L0.94 3.75 Z" fill="#a087ff" />
          </svg>
        ))}
      </div>
      <p style={{ fontSize: "14px", color: "rgba(0,18,90,0.7)", fontWeight: 500, marginBottom: "10px" }}>Maßnahmenkatalog wird erstellt…</p>
      <p style={{ fontSize: "12px", transition: "opacity 1s ease", opacity: gedankeFade ? 1 : 0, maxWidth: "220px", lineHeight: 1.5, background: "linear-gradient(90deg, rgba(0,18,90,0.28) 0%, rgba(0,18,90,0.28) 20%, rgba(0,18,90,0.6) 50%, rgba(0,18,90,0.28) 80%, rgba(0,18,90,0.28) 100%)", backgroundSize: "200% 100%", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", animation: "textWelle 2.4s ease-in-out infinite" }}>{GEDANKEN[gedankeIdx]}</p>
      <style>{`
        @keyframes hexBounce { 0%, 60%, 100% { transform: translateY(0) scale(1); opacity: 0.5; } 30% { transform: translateY(-8px) scale(1.2); opacity: 1; } }
        @keyframes textWelle { 0% { background-position: 150% 0; } 100% { background-position: -50% 0; } }
        .katalog-btn-ghost { transition: background 0.15s, border-color 0.15s; }
        .katalog-btn-ghost:hover { background: rgba(100,210,180,0.1) !important; }
      `}</style>
    </div>
  );
}

type KatalogSidebarProps = MaterialProps & {
  bewertungId: string | null;
  kontext?: BewertungKontext;
  vorAuswahl: () => Promise<void>;
  katalog: Katalog | null;
  loading: boolean;
  aktualisiert: boolean;
  onFixieren: (massnahme: Massnahme) => void;
  onFeedback?: () => void;
  onAktualisieren?: () => void;
  chatHasMessages: boolean;
  error: string | null;
  onExportieren?: () => void;
  exportLaed?: boolean;
};

export function KatalogSidebar(props: KatalogSidebarProps) {
  const fortschritt = useFortschritt(props.bewertungId, props.vorAuswahl);
  return (
    <>
      <KatalogInhalt key={props.katalog?.version ?? "leer"} {...props} fortschritt={fortschritt} />
      {fortschritt.dialog}
    </>
  );
}

function KatalogInhalt({ material, auftrag, erstellen, materialFehler, fortschritt, kontext, katalog, loading, aktualisiert, onFixieren, onFeedback, onAktualisieren, chatHasMessages, error, onExportieren, exportLaed }: KatalogSidebarProps & { fortschritt: ReturnType<typeof useFortschritt> }) {
  const [aufgeklapptM, setAufgeklapptM] = useState<Record<number, boolean>>({});
  const [ausblickOffen, setAusblickOffen] = useState(false);

  if (loading && !katalog) return <KatalogLadeanzeige />;

  if (!katalog) {
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "32px", textAlign: "center" }}>
        <h2 style={{ fontSize: "16px", fontWeight: 700, marginBottom: "8px" }}>Maßnahmenkatalog</h2>
        <p role={error ? "alert" : undefined} style={{ fontSize: "14px", color: "rgba(0,18,90,0.55)" }}>{!onAktualisieren ? "Die KI-Beratung ist pausiert." : error ?? "Schildern Sie Ihr Anliegen im Chat. Hier erscheinen anschließend passende Maßnahmen."}</p>
        <MaterialArchiv material={material} />
        {error && onAktualisieren && <button onClick={onAktualisieren} style={{ marginTop: "12px", fontSize: "13px", textDecoration: "underline" }}><Symbol name="aktualisieren" /> Katalog erneut erstellen</button>}
      </div>
    );
  }

  const archiv = material.filter(eintrag => !kontext || !katalog.massnahmen.some(m => materialPasst(eintrag, m, kontext)));
  const auswahlListe = kontext && fortschritt.liste?.filter((f) => passtZumKontext(f.massnahme, kontext));
  const fruehere = kontext && auswahlListe?.filter((f) => !katalog.massnahmen.some((m) => gleicheMassnahme(f.massnahme, auswahl(m, kontext))));
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* Katalog-Header */}
      <div style={{ padding: "16px 20px 12px", borderBottom: "1px solid #dfe4eb", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
          <div>
            <p style={{ fontSize: "16px", fontWeight: 700, color: "#00125A", margin: 0 }}>Maßnahmenkatalog</p>
            <p style={{ fontSize: "12px", color: "#475674", margin: 0 }}>{katalog.massnahmen.length} {katalog.massnahmen.length === 1 ? "Maßnahme" : "Maßnahmen"}</p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            {loading ? (
              <span style={{ fontSize: "11px", color: "rgba(0,18,90,0.45)", display: "flex", alignItems: "center", gap: "5px" }}>
                <svg width="10" height="11" viewBox="0 0 10 11" fill="none" style={{ animation: "hexBounce 1.2s ease-in-out infinite" }}>
                  <path d="M5 0.5 L9.33 2.75 L9.33 7.25 L5 9.5 L0.67 7.25 L0.67 2.75 Z" fill="#a087ff" opacity="0.85" />
                </svg>
                Wird aktualisiert…
              </span>
            ) : chatHasMessages && onAktualisieren && (
              <button onClick={onAktualisieren} className="katalog-btn-ghost" style={{ fontSize: "12px", padding: "7px 10px", border: "1px solid #75b8a4", borderRadius: "6px", background: "#fff", cursor: "pointer", color: "#006544", whiteSpace: "nowrap" }}>
                <Symbol name="aktualisieren" /> Katalog aktualisieren
              </button>
            )}
            {onExportieren && (
              <button disabled={exportLaed || loading} onClick={onExportieren} className="katalog-btn-ghost" style={{ fontSize: "12px", padding: "7px 10px", border: "1px solid #75b8a4", borderRadius: "6px", background: "#fff", cursor: (exportLaed || loading) ? "wait" : "pointer", color: "#006544", opacity: (exportLaed || loading) ? 0.6 : 1, whiteSpace: "nowrap" }}>
                {exportLaed ? "Erstelle PDF…" : "↓ PDF herunterladen"}
              </button>
            )}
          </div>
        </div>
        {onFeedback ? (
          <div style={{ fontSize: "13px", lineHeight: 1.5, color: "#00125A", marginBottom: "6px" }}>
            Dieser KI-Entwurf lässt sich im Chat anpassen. Fixierte Maßnahmen bleiben unverändert.{" "}
            <button type="button" className="btn-text" onClick={onFeedback} style={{ textDecoration: "underline", fontWeight: 600, cursor: "pointer" }}>
              Änderung im Chat vorschlagen →
            </button>
          </div>
        ) : <p style={{ fontSize: "13px" }}>{katalog.disclaimer}</p>}
        <p role="status" style={{ fontSize: "12px", color: aktualisiert ? "#006544" : "#475674", margin: 0 }}>
          {aktualisiert ? <><Symbol name="haken" /> Katalog aktualisiert</> : "Stand"} · {new Date(katalog.erstellt_am).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} Uhr
        </p>
        {auftrag && <p role="status" style={{ fontSize: "13px", color: "#006544" }}>{auftrag.art === "plan" ? "Umsetzungsplan" : "Vorlage"} wird erstellt …</p>}
        {materialFehler && <p role="alert" style={{ fontSize: "13px", color: "#b91c1c" }}>{materialFehler}</p>}
        {fortschritt.hinweis}
        {auswahlListe && (
          <p style={{ marginTop: "8px", fontSize: "12px", color: "#334368" }}>
            {auswahlListe.length === 0 ? "Öffnen Sie eine Maßnahme, um sie zu verfolgen." : (
              <>{auswahlListe.length} ausgewählt · <a href="/konto" className="underline">Zur Übersicht in „Mein Bereich“</a></>
            )}
          </p>
        )}
        {error && <p role="alert" style={{ fontSize: "12px", color: "#b91c1c" }}>{error}</p>}
      </div>

      {/* Gruppen */}
      <div style={{ flex: 1, minHeight: "140px", overflowY: "auto", padding: "12px 20px 20px" }}>
        <Zeitplan katalog={katalog} oeffnen={i => {
          setAufgeklapptM(p => ({ ...p, [i]: true }));
          requestAnimationFrame(() => {
            const karte = document.getElementById(`massnahme-${i}`);
            karte?.focus({ preventScroll: true });
            karte?.scrollIntoView({ block: "start" });
          });
        }} />
        <MaterialArchiv material={archiv} />
        {!!fruehere?.length && (
          <section className="mb-4 rounded-lg bg-slate-100 p-3 text-xs text-[#00125A]">
            <h3 className="font-semibold">Ihre Auswahl aus früheren Katalogen</h3>
            {fruehere.map((f) => (
              <button type="button" key={f.fassung} onClick={() => fortschritt.bearbeiten({ massnahme: f.massnahme, bisher: f })}
                className="mt-2 block text-left underline">{f.massnahme.titel} · {STATUS[f.status]} · Bearbeiten →</button>
            ))}
          </section>
        )}
        {gruppiereKatalog(katalog).map((g) => {
          const ms = g.massnahmen;
          const farben = GRUPPEN_FARBEN[g.id];
          if (!ms.length) return null;
          return (
            <div key={g.label} style={{ marginBottom: "20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "rgba(0,18,90,0.7)", letterSpacing: "0.01em" }}>{g.label}</span>
                <span style={{ fontSize: "10px", background: "#edf0f7", color: "rgba(0,18,90,0.55)", borderRadius: "10px", padding: "1px 6px" }}>{ms.length}</span>
              </div>
              {ms.map((m, idx) => {
                const globalIdx = katalog.massnahmen.indexOf(m);
                const open = !!aufgeklapptM[globalIdx];
                const massnahme = kontext && auswahl(m, kontext);
                const bisher = massnahme && auswahlListe?.find((f) => gleicheMassnahme(f.massnahme, massnahme));
                return (
                  <div key={idx} style={{ border: `1px solid ${farben.border}`, borderRadius: "8px", padding: "10px 12px", marginBottom: "8px", background: farben.bg }}>
                    <button
                      id={`massnahme-${globalIdx}`}
                      aria-expanded={open}
                      onClick={() => setAufgeklapptM((p) => ({ ...p, [globalIdx]: !p[globalIdx] }))}
                      style={{ width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}
                    >
                      <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                        <div style={{ flex: 1 }}>
                          <span style={{ fontSize: "13px", fontWeight: 600, color: "#00125A", display: "block", lineHeight: 1.4 }}>{m.titel}</span>
                          <span style={{ fontSize: "10px", padding: "1px 6px", borderRadius: "4px", background: farben.badge, color: farben.badgeText, fontWeight: 600, marginTop: "4px", display: "inline-block" }}>{m.bereich}</span>
                          {m.fixiert && <span style={{ fontSize: "12px", fontWeight: 600, color: "#006544" }}> · Fixiert</span>}
                          {bisher && <span style={{ fontSize: "12px", fontWeight: 600, color: "#00125A" }}> · {STATUS[bisher.status]}</span>}
                          <span style={{ display: "block", marginTop: "6px", fontSize: "12px", fontWeight: 600, color: "#00125A" }}>
                            <AufklappText offen={open} details />
                          </span>
                        </div>
                      </div>
                    </button>
                    {open && (
                      <div style={{ marginTop: "8px" }}>
                        <p style={{ fontSize: "12px", color: "#1a2e5a", lineHeight: 1.6, margin: "0 0 6px" }}>{m.beschreibung}</p>
                        {m.verantwortung === "fremd" && (
                          <>
                            {m.wer && <p style={{ fontSize: "11px", color: "rgba(0,18,90,0.55)", margin: "4px 0" }}><strong style={{ color: "#1a2e5a" }}>Entscheidet:</strong> {m.wer}</p>}
                            {m.eigener_beitrag && <p style={{ fontSize: "11px", color: "rgba(0,18,90,0.55)", margin: "4px 0" }}><strong style={{ color: "#1a2e5a" }}>Ihr Beitrag:</strong> {m.eigener_beitrag}</p>}
                          </>
                        )}
                        <Pruefhinweise hinweise={m.hinweise} />
                        <KatalogQuellen quellen={m.quellen} />
                        <Arbeitsmaterial massnahme={m} erstellen={erstellen} auftrag={auftrag}
                          eintrag={kontext && material.find(e => materialPasst(e, m, kontext))} />
                        <button type="button" className="katalog-btn-ghost" onClick={() => onFixieren(m)}
                          style={{ fontSize: "13px", color: "#00125A", padding: "6px 10px", border: "1px solid #8794ab", borderRadius: "5px", margin: "6px 6px 0 0", cursor: "pointer" }}>
                          {m.fixiert ? "− Fixierung lösen" : "+ Maßnahme fixieren"}
                        </button>
                        {massnahme && auswahlListe && (
                          <button type="button" className="katalog-btn-ghost" onClick={() => fortschritt.bearbeiten({ massnahme, bisher })}
                            style={{ fontSize: "13px", color: "#00125A", padding: "6px 10px", border: "1px solid #8794ab", borderRadius: "5px", marginTop: "6px" }}>
                            {bisher ? <><Symbol name="bearbeiten" /> Status und Notiz bearbeiten</> : "+ Maßnahme verfolgen"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        {mitHinweisen(katalog) && <p style={{ fontSize: "12px", lineHeight: 1.5, color: "#334368", margin: "0 0 16px" }}>{HINWEIS_FUSSNOTE}</p>}
        {/* Background on the municipality, so it follows the measures and stays closed until asked for. */}
        {katalog.ausblick && (
          <section aria-label="Ausblick 2040" style={{ background: "#f5f4ff", color: "#1a2e5a", borderRadius: "8px", padding: "10px 12px", fontSize: "13px", lineHeight: 1.5 }}>
            <h2 style={{ margin: 0 }}>
              <button
                aria-expanded={ausblickOffen}
                onClick={() => setAusblickOffen((o) => !o)}
                style={{ width: "100%", display: "flex", gap: "8px", alignItems: "center", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0, color: "#00125A", fontWeight: 700, fontSize: "15px" }}
              >
                Ausblick 2040
                <span style={{ fontSize: "12px", marginLeft: "auto" }}><AufklappText offen={ausblickOffen} /></span>
              </button>
            </h2>
            {ausblickOffen && (
              <div style={{ paddingLeft: "20px" }}>
                <p style={{ marginTop: "8px" }}>{katalog.ausblick.grundlage}</p>
                {ausblickFolgen(katalog.ausblick).map(([thema, text]) => (
                  <p key={thema} style={{ marginTop: "8px" }}><strong>{thema}</strong><br />{text}</p>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

