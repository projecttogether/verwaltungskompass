"use client";

import { useRouter } from "next/navigation";
import { Symbol, AufklappText } from "./symbol";
import React, { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from "react";
import {
  FRAGEN,
  KATEGORIEN,
  EBENEN,
  FRAGEBOGEN_VERSION,
  getFrageText,
  frageFortschritt,
  ohneAntwort,
  generiereEinschaetzung,
  type Ebene,
  type Kategorie,
} from "@/lib/reifegrad-model";
import { BeratungText } from "./beratung-text";
import { einleitung, fortsetzbareAntwort, sichtbarerStream, sichtbarerText } from "@/lib/beratung";
import { kiBeimStart, type KiAnbieter, type KiOption } from "@/lib/ki-auswahl";
import { Radar } from "./radar";
import radarStil from "./radar.module.css";
import { Fortschritt } from "./fortschritt";
import fortschrittStil from "./fortschritt.module.css";
import { KiAuswahl } from "./ki-auswahl";
import { useBeratung } from "./use-beratung";
import { Dokumente } from "./dokumente";
import { KatalogSidebar } from "./katalog-sidebar";
import { exportiereErgebnis, exportiereVollbericht } from "./pdf-export";
import { KommuneInput } from "./kommune-input";
import { useVerzeichnis } from "./kommunen-verzeichnis";
import { ChatEingabe } from "./chat-eingabe";
import { loescheSitzung, speichereSitzung } from "./sitzungsspeicher";
import { merkeStart, startzustand } from "./startzustand";
import { useBewertungSpeicher } from "./use-bewertung-speicher";
import { SpeicherKnopf } from "./speicher-knopf";
import { KontoLink } from "@/components/konto/seitenkopf";
import { meldeNutzung } from "@/components/nutzung";
import { ergebnisEreignis } from "@/lib/nutzung";
import { DatenschutzHinweis, type DatenschutzAngaben } from "@/components/datenschutz-hinweis";
import { LogoLink, useProduktname } from "@/components/marke";
import { bisherUebersprungen, ergebnis, type BewertungStand, type BewertungPhase as Phase } from "@/lib/bewertung";
import { MODI, SICHTBARKEIT, type Modus, type Organisation } from "@/lib/organisation";
import { kontoBrowser } from "@/lib/konto-browser";
import type { Profil } from "@/lib/konten";

/** Account state from the server page. All of it is empty when accounts are disabled. */
export interface KontoStart {
  aktiv: boolean;
  organisationen: Organisation[];
  /** ?neu=1&organisation=<id>: details the organisation filled in for its members. */
  vorbereitung: { id: string; name: string; modus: Modus; einheit: string | null; kommune: string; vorgaben: string } | null;
  /** Signed-in member. `profil` is null for accounts pending deletion or when it could not be loaded. */
  mitglied: { vorgemerkt: boolean; profil: Profil | null } | null;
  /** Saved assessment opened with ?bewertung=<id>. */
  bewertung: { id: string; vorherigeId: string | null; revision: number; stand: BewertungStand } | null;
  /** The id from ?bewertung=<id>, also when it could not be loaded. */
  angefragt: string | null;
  /** ?neu=1: start a new assessment, pre-filled from the profile. */
  neu: boolean;
  /** ?speichern=1: save the tab's assessment right after sign-in. */
  speichern: boolean;
}

const MIT_SPEICHERN = "/check?speichern=1";
const MAX_EINGABE = 4000;

// Purple hexagon SVG avatar for assistant messages
const HexAvatar = () => (
  <div style={{ width: "28px", height: "28px", flexShrink: 0, marginTop: "2px" }}>
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none">
      <path d="M14 2 L24.5 8 L24.5 20 L14 26 L3.5 20 L3.5 8 Z" fill="#a087ff" />
    </svg>
  </div>
);

const subscribeMount = () => () => {};
const browserSnapshot = () => true;
const serverSnapshot = () => false;

/** `datenschutz`: what the privacy notice says, shown before the first AI request. */
type CheckProps = {
  optionen: KiOption[];
  serverort: string | null;
  konto: KontoStart;
  datenschutz: Omit<DatenschutzAngaben, "kiAnbieter">;
};

export default function Check(props: CheckProps) {
  const browser = useSyncExternalStore(subscribeMount, browserSnapshot, serverSnapshot);
  // A browser-only remount lets initializers read tab storage without changing
  // the server snapshot during hydration or cascading state updates in an effect.
  return <CheckInhalt key={browser ? "tab" : "server"} {...props} browser={browser} />;
}

function CheckInhalt({ optionen, serverort, konto, datenschutz: hinweise, browser }: CheckProps & { browser: boolean }) {
  const router = useRouter();
  const produktname = useProduktname();
  const verzeichnis = useVerzeichnis();
  const [start] = useState(() => browser ? startzustand(konto) : { auftrag: konto, sitzung: null, nichtGeoeffnet: !!konto.angefragt && !konto.bewertung });
  const initial = start.sitzung?.stand;
  const startAnbieter = kiBeimStart(optionen, initial);
  const [kiAnbieter, setKiAnbieter] = useState(startAnbieter);
  const aktiv = optionen.find((o) => o.id === kiAnbieter);
  const aiEnabled = !!aktiv;
  const datenschutz = { ...hinweise, kiAnbieter: aktiv?.name ?? null };
  const darfSpeichern = !!konto.mitglied && !konto.mitglied.vorgemerkt;
  // A tab restored on the results skipped the first step.
  const hinweisWiederholen = initial?.phase === "ergebnis" && aiEnabled;
  const [phase, setPhase] = useState<Phase>(initial?.phase ?? "kontext");
  // A new assessment (?neu=1) renders pre-filled from the profile on the server.
  const startProfil = konto.mitglied?.profil ?? null;
  const vorbereitung = start.auftrag.vorbereitung;
  const [kommune, setKommune] = useState(initial?.kontext.orgName ?? (vorbereitung?.kommune || startProfil?.kommune) ?? "");
  const [vorgaben, setVorgaben] = useState((initial ? initial.kontext.vorgaben : vorbereitung?.vorgaben) ?? "");
  const [orgTyp] = useState("Kommune");
  const [ebene, setEbene] = useState<Ebene>(initial?.kontext.ebene ?? "gesamtverwaltung");
  const [positionFachbereich, setPositionFachbereich] = useState(initial?.kontext.positionFachbereich ?? startProfil?.fachbereich ?? "");
  const [funktion, setFunktion] = useState(initial?.kontext.funktion ?? startProfil?.funktion ?? "");
  const [antworten, setAntworten] = useState<Record<string, number>>(initial?.antworten ?? {});
  const [skips, setSkips] = useState(() => initial ? bisherUebersprungen(initial) : []);
  const [aktuelleFrageIndex, setAktuelleFrageIndex] = useState(initial?.aktuelleFrage ?? 0);
  const [chatInput, setChatInput] = useState("");
  const [katalogFeedback, setKatalogFeedback] = useState(false);
  const chatFeld = useRef<HTMLTextAreaElement>(null);
  const [aufgeklappt, setAufgeklappt] = useState<Record<string, boolean>>({});
  const [gesamtOffen, setGesamtOffen] = useState(false);
  const melde = konto.aktiv ? meldeNutzung : undefined;
  const startId = darfSpeichern ? start.sitzung?.bewertungId ?? undefined : undefined;
  const { beratung, dokumente, material, materialAuftrag, materialFehler, messages, chatLaed, streamContent, katalog, katalogLoading, katalogError, katalogUpdated, katalogRevision, erklaerungen, erklaerungLaed } = useBeratung(initial, startAnbieter, { melde, bewertungId: startId });

  // Only a fresh check has a known start. Reloads and saved assessments resume without a timer.
  const beginn = useRef<number | null>(null);
  useEffect(() => {
    if (browser && melde && !initial && beginn.current === null) {
      beginn.current = performance.now();
      melde("start");
    }
  }, [browser, melde, initial]);

  const [streamAnzeige, setStreamAnzeige] = useState({ nachrichten: -1, text: "" });
  const streamLaenge = useRef({ nachrichten: -1, laenge: 0 });
  const displayedStream = streamContent === null ? null : streamAnzeige.nachrichten === messages.length ? streamAnzeige.text : "";
  useEffect(() => {
    if (streamContent === null) return;
    const target = streamContent;
    if (streamLaenge.current.nachrichten !== messages.length) streamLaenge.current = { nachrichten: messages.length, laenge: 0 };
    let timer: ReturnType<typeof setTimeout>;
    const advance = () => {
      streamLaenge.current.laenge = Math.min(streamLaenge.current.laenge + 6, target.length);
      setStreamAnzeige({ nachrichten: messages.length, text: sichtbarerStream(target.slice(0, streamLaenge.current.laenge)) });
      if (streamLaenge.current.laenge < target.length) timer = setTimeout(advance, 16);
    };
    timer = setTimeout(advance, 0);
    return () => clearTimeout(timer);
  }, [streamContent, messages.length]);
  const [mobileTab, setMobileTab] = useState<"chat" | "katalog">("chat");
  const [exportLaed, setExportLaed] = useState(false);
  const [exportFehler, setExportFehler] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Resizable split panel state
  const [katalogWidth, setKatalogWidth] = useState(420);
  const resizingRef = useRef(false);
  const lastXRef = useRef(0);

  const onResizeMouseDown = useCallback((e: React.MouseEvent) => {
    resizingRef.current = true;
    lastXRef.current = e.clientX;
    e.preventDefault();
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const dx = lastXRef.current - e.clientX;
      lastXRef.current = e.clientX;
      setKatalogWidth((w) => Math.max(280, Math.min(700, w + dx)));
    };
    const onMouseUp = () => { resizingRef.current = false; };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, katalogRevision]);

  // Every step and every question starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [phase, aktuelleFrageIndex]);

  // Pre-warm jsPDF when ergebnis phase loads so the first export doesn't trigger a cold chunk fetch
  useEffect(() => {
    if (phase === "ergebnis") { void import("jspdf"); }
  }, [phase]);

  const geladen = browser;
  // ?bewertung=<id> could not be opened (signed out, deleted, or the database failed).
  const [nichtGeoeffnet, setNichtGeoeffnet] = useState(start.nichtGeoeffnet);
  // An assessment keeps the questionnaire version it was created with.
  const [fragebogenVersion] = useState(initial?.fragebogenVersion ?? FRAGEBOGEN_VERSION);

  // Serializable state of this assessment; null until a municipality is entered.
  const stand = useMemo<BewertungStand | null>(() => {
    if (!kommune.trim()) return null;
    return {
      version: 1,
      fragebogenVersion,
      kiAnbieter,
      phase,
      aktuelleFrage: aktuelleFrageIndex,
      uebersprungen: skips,
      kontext: { orgName: kommune, funktion, positionFachbereich, ebene, ...(vorgaben ? { vorgaben } : {}) },
      antworten,
      nachrichten: messages.filter((m) => !m.error),
      katalog,
      ...(material.length ? { material } : {}),
    };
  }, [fragebogenVersion, kiAnbieter, phase, aktuelleFrageIndex, skips, kommune, vorgaben, funktion, positionFachbereich, ebene, antworten, messages, katalog, material]);

  const speicher = useBewertungSpeicher(stand, { aktiv: darfSpeichern, pausiert: !geladen || chatLaed });

  const bewertungId = darfSpeichern && speicher.status !== "konflikt" ? speicher.bewertungId : null;

  const vorherigeId = bewertungId && bewertungId === start.sitzung?.bewertungId ? start.sitzung.vorherigeId : null;

  // Link the initialized tab state to external account/advice services after mount.
  useEffect(() => {
    if (!browser) return;
    merkeStart(konto);
    const { auftrag } = start;
    if (auftrag.neu) loescheSitzung();
    if (auftrag.angefragt || auftrag.neu || auftrag.speichern) history.replaceState(history.state, "", "/check");
    const sitzung = start.sitzung;
    if (!sitzung) return;
    const s = sitzung.stand;
    if (darfSpeichern && auftrag.bewertung) speicher.verknuepfe(auftrag.bewertung.id, auftrag.bewertung.revision, s);
    else if (darfSpeichern && sitzung.bewertungId) void speicher.pruefeUndVerknuepfe(sitzung.bewertungId, sitzung.revision, s);
    if (auftrag.speichern && darfSpeichern && !sitzung.bewertungId) void speicher.erstelle(s);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { beratung.setBewertungId(bewertungId); }, [beratung, bewertungId]);

  useEffect(() => {
    if (geladen && stand) speichereSitzung({ stand, vorherigeId, bewertungId: speicher.bewertungId, revision: speicher.revision });
  }, [geladen, stand, vorherigeId, speicher.bewertungId, speicher.revision]);

  function starten(ziel: "assessment" | "chat") {
    if (!stand) return;
    melde?.("kontext");
    setNichtGeoeffnet(false);
    goToPhase(ziel);
    if (!darfSpeichern) return;
    if (vorbereitung) void kontoBrowser.organisation({ aktion: "beginnen", id: vorbereitung.id, modus: vorbereitung.modus }).catch(() => {});
    // Members save automatically. The entered details become the profile for the next assessment.
    if (speicher.bewertungId) {
      void kontoBrowser.speichereProfil({ kommune: kommune.trim(), funktion: funktion.trim(), fachbereich: positionFachbereich.trim() }).catch(() => {});
    } else {
      void speicher.erstelle({ ...stand, phase: ziel });
    }
  }

  function speichern() {
    if (stand) void speicher.erstelle(stand);
  }

  // Shown in every phase: this tab stopped saving because another tab saved first.
  const konfliktLeiste = speicher.status === "konflikt" && speicher.bewertungId ? (
    <div role="alert" style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50, background: "#fbbf24", color: "#00115a", padding: "10px 16px", fontSize: "13px", lineHeight: 1.5, textAlign: "center" }}>
      Diese Bewertung wurde in einem anderen Fenster geändert. Änderungen in diesem Fenster werden nicht gespeichert.{" "}
      <a href={`/check?bewertung=${encodeURIComponent(speicher.bewertungId)}`} style={{ color: "#00115a", fontWeight: 700 }}>Gespeicherte Fassung öffnen</a>
    </div>
  ) : null;

  const nichtGeoeffnetHinweis = nichtGeoeffnet && konto.angefragt ? (
    <div role="status" style={{ background: "rgba(251,191,36,0.15)", borderBottom: "1px solid rgba(251,191,36,0.4)", color: "#ffffff", padding: "10px 16px", fontSize: "13px", lineHeight: 1.5, textAlign: "center" }}>
      {konto.mitglied ? (
        <>Diese gespeicherte Bewertung konnte nicht geöffnet werden.{" "}
          <a href="/konto" style={{ color: "#fbbf24", fontWeight: 700 }}>Zu meinen Bewertungen →</a></>
      ) : (
        <>Melden Sie sich an, um diese gespeicherte Bewertung zu öffnen.{" "}
          <a href={`/anmelden?weiter=${encodeURIComponent(`/check?bewertung=${encodeURIComponent(konto.angefragt)}`)}`} style={{ color: "#fbbf24", fontWeight: 700 }}>Anmelden →</a></>
      )}
    </div>
  ) : null;

  const kontoLink = konto.aktiv ? <KontoLink angemeldet={!!konto.mitglied} weiter={kommune.trim() ? MIT_SPEICHERN : "/check"} /> : null;
  // Narrow screens show municipality and level as one short line below the logo (globals.css).
  const kopfSchmal = (
    <div className="kopf-schmal" title={kommune || undefined}>
      {kommune.trim() && <><span className="kopf-schmal-kommune">{verzeichnis?.kurzName(kommune) ?? kommune.trim()}</span><span aria-hidden="true">·</span></>}
      <span style={{ color: "#64d2b4", fontWeight: 600 }}>{EBENEN[ebene].kurzLabel}</span>
    </div>
  );
  const speicherKnopf = (kompakt?: boolean) => (
    <SpeicherKnopf kontenAktiv={konto.aktiv} angemeldet={!!konto.mitglied} darfSpeichern={darfSpeichern}
      bewertungId={speicher.bewertungId} status={speicher.status} onSpeichern={speichern} kompakt={kompakt} />
  );

  const hatAntworten = Object.keys(antworten).length > 0;
  const beratungBegonnen = messages.length > 0 || !!katalog || material.length > 0;
  const zeigeBeratung = aiEnabled || beratungBegonnen;
  const scoreResult = phase === "ergebnis" && stand ? ergebnis(stand) : null;

  function wechsleAnbieter(neu: KiAnbieter | null) {
    if (dokumente.length) beratung.setzeDokumente([]);
    setKiAnbieter(neu);
    if (phase === "ergebnis" || phase === "chat") {
      beratung.aktualisiereKontext({ orgName: kommune, orgTyp, vorgaben: vorgaben || undefined, funktion, positionFachbereich, ebene, antworten, kiAnbieter: neu }, neu !== null);
      if (phase === "chat" && neu) beratung.start();
    }
  }

  const sichtbarkeit = vorbereitung ? (
    <p style={{ fontSize: 13, color: "#d1d7f0", marginBottom: 14, overflowWrap: "anywhere", lineHeight: 1.6 }}>
      <strong>{vorbereitung.name} · {MODI[vorbereitung.modus]}</strong>{vorbereitung.einheit && ` · ${vorbereitung.einheit}`}<br />
      {SICHTBARKEIT[vorbereitung.modus]} Diese Bewertung bleibt bis zu Ihrer Freigabe privat.
    </p>
  ) : konto.organisationen.length > 0 && (
    <p style={{ fontSize: 13, color: "#d1d7f0", marginBottom: 14, overflowWrap: "anywhere" }}>
      Diese Bewertung bleibt bis zu Ihrer Freigabe privat. {konto.organisationen.map(o => `${o.name} (${MODI[o.modus]})`).join(" · ")}
    </p>
  );
  const auswahl = (
    <KiAuswahl optionen={optionen} anbieter={kiAnbieter} serverort={serverort} konten={konto.aktiv}
      kompakt={phase === "chat"} onWechsel={wechsleAnbieter}
      bestaetigen={phase === "chat" || phase === "ergebnis" || beratungBegonnen} />
  );

  // Buttons and browser history must resume the same conversation with current evidence.
  const goToPhase = useCallback((ziel: Phase, ausVerlauf = false, aktuelleAntworten = antworten) => {
    if (!kommune.trim()) ziel = "kontext";
    if (ziel === "ergebnis" && !Object.keys(aktuelleAntworten).length) ziel = "assessment";
    if (ziel === "ergebnis" || ziel === "chat") {
      beratung.aktualisiereKontext({ orgName: kommune, orgTyp, vorgaben: vorgaben || undefined, funktion, positionFachbereich, ebene, antworten: aktuelleAntworten, kiAnbieter }, aiEnabled);
      if (ziel === "chat") {
        setMobileTab("chat");
        beratung.start();
      }
    } else {
      beratung.cancel();
    }
    if (!ausVerlauf) {
      // Next can replace the initial history entry during hydration.
      if (history.state?.phase !== phase) history.replaceState({ phase }, "");
      history.pushState({ phase: ziel }, "");
    }
    setPhase(ziel);
  }, [phase, beratung, antworten, ebene, kommune, vorgaben, orgTyp, funktion, positionFachbereich, aiEnabled, kiAnbieter]);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      if (e.state?.phase) goToPhase(e.state.phase, true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [goToPhase]);

  function zurueckZuFragen() {
    goToPhase("assessment");
    setAktuelleFrageIndex(hatAntworten ? FRAGEN.length - 1 : 0);
  }

  function sendMessage(text?: string) {
    const content = (text ?? chatInput).trim();
    if (!aiEnabled || !content || chatLaed) return;
    if (text === undefined) {
      setChatInput("");
      setKatalogFeedback(false);
    }
    void beratung.sendMessage(content, text === undefined && katalogFeedback);
  }

  function feedbackGeben() {
    setMobileTab("chat");
    setKatalogFeedback(true);
    requestAnimationFrame(() => chatFeld.current?.focus());
  }

  const getFarbe = (prozent: number) => {
    if (prozent < 30) return { dot: "#ef4444" };
    if (prozent < 50) return { dot: "#f97316" };
    if (prozent < 70) return { dot: "#eab308" };
    if (prozent < 85) return { dot: "#22c55e" };
    return { dot: "#0ea5e9" };
  };

  const gesamtFarbe = scoreResult ? getFarbe(scoreResult.prozent) : { dot: "rgba(255,255,255,0.3)" };

  // ---- KONTEXT ----
  if (phase === "kontext") {
    const bereit = kommune.trim().length > 0;
    return (
      <div style={{ minHeight: "100vh", background: "#00115a", display: "flex", flexDirection: "column", fontFamily: "var(--font-rubik), sans-serif" }}>
        {konfliktLeiste}
        {nichtGeoeffnetHinweis}
        <div style={{ padding: "16px 32px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <LogoLink />
          {kontoLink}
        </div>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 24px" }}>
          <div style={{ width: "100%", maxWidth: "520px" }}>
            <h1 style={{ fontSize: "clamp(20px, 4vw, 26px)", fontFamily: "var(--font-fraunces), serif", fontWeight: 400, color: "#ffffff", lineHeight: 1.3, marginBottom: "32px", letterSpacing: "-0.01em" }}>
              Bevor wir starten, ein paar Angaben zu Ihrer Person
            </h1>
            <div style={{ display: "flex", flexDirection: "column", gap: "20px", marginBottom: "32px" }}>
              <div>
                <label htmlFor="kommune" style={{ display: "block", fontSize: "14px", fontWeight: 600, color: "#ffffff", marginBottom: "6px" }}>
                  Für welche Kommune arbeiten Sie?
                </label>
                <KommuneInput id="kommune" zeigeGrunddaten={browser && aiEnabled} value={kommune} onChange={(value) => { if (value !== kommune) beratung.verwerfeAuswertung(); setKommune(value); }} />
              </div>
              <div>
                <label htmlFor="positionFachbereich" style={{ display: "block", fontSize: "14px", fontWeight: 600, color: "#ffffff", marginBottom: "6px" }}>
                  In welchem Fachbereich sind Sie tätig?
                </label>
                <input
                  type="text"
                  id="positionFachbereich"
                  value={positionFachbereich}
                  maxLength={300}
                  onChange={(e) => { beratung.verwerfeAuswertung(); setPositionFachbereich(e.target.value); }}
                  placeholder="z. B. Bürgeramt, Stadtplanung, IT & Digitalisierung"
                  style={{ width: "100%", padding: "11px 14px", border: "1px solid rgba(255,255,255,0.2)", borderRadius: "4px", fontSize: "14px", fontFamily: "var(--font-rubik), sans-serif", color: "#ffffff", outline: "none", boxSizing: "border-box", background: "rgba(255,255,255,0.08)" }}
                />
              </div>
              <div>
                <label htmlFor="funktion" style={{ display: "block", fontSize: "14px", fontWeight: 600, color: "#ffffff", marginBottom: "6px" }}>
                  Was ist Ihre Funktion oder Position?
                </label>
                <input
                  type="text"
                  id="funktion"
                  value={funktion}
                  maxLength={300}
                  onChange={(e) => { beratung.verwerfeAuswertung(); setFunktion(e.target.value); }}
                  placeholder="z. B. Sachbearbeitung, Abteilungsleitung, Digitalisierungsbeauftragte/r"
                  style={{ width: "100%", padding: "11px 14px", border: "1px solid rgba(255,255,255,0.2)", borderRadius: "4px", fontSize: "14px", fontFamily: "var(--font-rubik), sans-serif", color: "#ffffff", outline: "none", boxSizing: "border-box", background: "rgba(255,255,255,0.08)" }}
                />
              </div>
              <div>
                <label htmlFor="ebene" style={{ display: "block", fontSize: "14px", fontWeight: 600, color: "#ffffff", marginBottom: "6px" }}>
                  Für welche Ebene möchten Sie die Verwaltungsmodernisierung einschätzen?
                </label>
                <div style={{ position: "relative" }}>
                  <select
                    id="ebene"
                    value={ebene}
                    onChange={(e) => { beratung.verwerfeAuswertung(); setEbene(e.target.value as Ebene); }}
                    style={{ width: "100%", padding: "11px 40px 11px 14px", border: "1px solid rgba(255,255,255,0.2)", borderRadius: "4px", fontSize: "14px", fontFamily: "var(--font-rubik), sans-serif", color: "#ffffff", outline: "none", boxSizing: "border-box", background: "rgba(255,255,255,0.08)", cursor: "pointer", appearance: "none", WebkitAppearance: "none" }}
                  >
                    {(Object.keys(EBENEN) as Ebene[]).map((e) => (
                      <option key={e} value={e} style={{ background: "#00115a", color: "#ffffff" }}>
                        {EBENEN[e].label} ({EBENEN[e].beispiele})
                      </option>
                    ))}
                  </select>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", pointerEvents: "none", color: "rgba(255,255,255,0.6)" }}>
                    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>
            </div>
            {vorgaben && (
              <div style={{ border: "1px solid rgba(255,255,255,0.2)", borderRadius: "4px", padding: "16px 18px", marginBottom: "28px", fontSize: "13px", lineHeight: 1.7, color: "#ffffff", overflowWrap: "anywhere" }}>
                <strong>Von Ihrer Organisation vorbereitet</strong>
                <p style={{ whiteSpace: "pre-line", margin: "6px 0" }}>{vorgaben}</p>
                {aiEnabled && <p style={{ color: "#d1d7f0", margin: "0 0 6px" }}>Die Angaben fließen in die KI-Beratung ein.</p>}
                <button type="button" className="btn-text" onClick={() => { beratung.verwerfeAuswertung(); setVorgaben(""); }}
                  style={{ background: "none", border: "none", padding: 0, color: "#64d2b4", fontSize: "13px", cursor: "pointer" }}>Angaben nicht verwenden</button>
              </div>
            )}
            <div style={{ background: "rgba(100,210,180,0.12)", border: "1px solid rgba(100,210,180,0.3)", borderRadius: "4px", padding: "16px 18px", marginBottom: "28px" }}>
              <p style={{ fontSize: "13px", color: "#ffffff", lineHeight: 1.7, margin: 0 }}>
                {aiEnabled
                  ? "Mit dem Fragebogen erhalten Sie eine Einschätzung Ihres Modernisierungsgrades. Sie können auch direkt mit Ihrem Anliegen in die Beratung einsteigen und die Fragen später beantworten."
                  : "Hinweis: Die folgenden Fragen zur Bestimmung des Modernisierungsgrades sind bewusst allgemein gehalten, um möglichst viele Verwaltungsbereiche abzudecken. Manche Fragen zielen auf Themen ab, die Sie in Ihrer aktuellen Position möglicherweise nicht direkt beeinflussen können."}
              </p>
            </div>
            {sichtbarkeit}
            {auswahl}
            {/* Both paths show the notice before any provider request. */}
            <DatenschutzHinweis variante="ausfuehrlich" {...datenschutz}
              style={{ fontSize: "12px", color: "rgba(255,255,255,0.8)", lineHeight: 1.65, margin: "0 0 28px" }} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
              <button
                disabled={!bereit}
                aria-describedby={bereit ? undefined : "start-hinweis"}
                onClick={() => starten("assessment")}
                className="btn-primary"
                style={{ flex: "1 1 250px", padding: "13px 12px", background: bereit ? "#64d2b4" : "rgba(255,255,255,0.1)", color: bereit ? "#00115a" : "rgba(255,255,255,0.3)", border: "none", borderRadius: "4px", fontSize: "15px", fontWeight: 700, cursor: bereit ? "pointer" : "not-allowed" }}
              >
                Fragebogen starten ({FRAGEN.length} Fragen) →
              </button>
              {zeigeBeratung && (
                <button
                  disabled={!bereit}
                  aria-describedby={bereit ? undefined : "start-hinweis"}
                  onClick={() => starten("chat")}
                  className="btn-ghost"
                  style={{ flex: "1 1 190px", padding: "13px 12px", background: "none", border: "1px solid currentColor", borderRadius: "4px", color: bereit ? "#64d2b4" : "rgba(255,255,255,0.3)", fontSize: "15px", fontWeight: 700, cursor: bereit ? "pointer" : "not-allowed" }}
                >
                  {beratungBegonnen ? "Zurück zur Beratung" : "Direkt zur Beratung"} →
                </button>
              )}
            </div>
            {!bereit && (
              <p id="start-hinweis" style={{ fontSize: "14px", color: "#ffffff", lineHeight: 1.6, marginTop: "12px" }}>
                Tragen Sie oben zuerst Ihre Kommune ein. Die anderen Angaben sind freiwillig.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---- ASSESSMENT ----
  if (phase === "assessment") {
    const frage = FRAGEN[aktuelleFrageIndex];
    const frageTexte = getFrageText(frage, ebene);
    const fortschritt = frageFortschritt(antworten, skips);
    const istLetzte = aktuelleFrageIndex === FRAGEN.length - 1;
    const gewaehlteAntwort = antworten[frage.id];
    const beantwortet = gewaehlteAntwort !== undefined;
    const nachUeberspringen = ohneAntwort(antworten, frage.id);
    const ohneWeitereAntwort = istLetzte && !Object.keys(nachUeberspringen).length;

    function weiter(aktuell = antworten) {
      if (aktuell[frage.id] === undefined && !skips.includes(frage.id)) setSkips([...skips, frage.id]);
      // The final question already starts analysis. Use the new answers before React renders again.
      if (aktuell !== antworten) {
        beratung.verwerfeAuswertung();
        setAntworten(aktuell);
      }
      if (!istLetzte) setAktuelleFrageIndex((i) => i + 1);
      else if (Object.keys(aktuell).length) {
        melde?.(ergebnisEreignis(beginn.current === null ? null : performance.now() - beginn.current));
        beginn.current = null;
        goToPhase("ergebnis", false, aktuell);
      } else {
        setAktuelleFrageIndex(0);
        goToPhase("kontext");
      }
    }

    return (
      <div style={{ minHeight: "100vh", background: "#00115a", display: "flex", flexDirection: "column", fontFamily: "var(--font-rubik), sans-serif" }}>
        {konfliktLeiste}
        <div className="check-kopf" style={{ padding: "16px 32px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <LogoLink />
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            {kommune && <span className="kopf-breit" style={{ fontSize: "13px", color: "rgba(255,255,255,0.7)" }}>{kommune}</span>}
            <span className="kopf-breit" style={{ fontSize: "12px", color: "#64d2b4", fontWeight: 600 }}>{EBENEN[ebene].kurzLabel}</span>
            <span style={{ fontSize: "13px", color: "#ffffff", whiteSpace: "nowrap" }}>{aktuelleFrageIndex + 1} / {FRAGEN.length}</span>
            {kontoLink}
          </div>
          {kopfSchmal}
        </div>
        <div style={{ height: "2px", background: "rgba(255,255,255,0.1)" }}>
          <div style={{ height: "100%", width: `${100 * (1 - fortschritt.offen / FRAGEN.length)}%`, background: "#64d2b4", transition: "width 0.3s ease" }} />
        </div>
        <div className={fortschrittStil.fragebogen}>
          <Fortschritt stand={fortschritt} aktuell={frage.id} />
          <div>
            <h2 style={{ fontSize: "19px", fontFamily: "var(--font-fraunces), serif", fontWeight: 400, color: "#ffffff", lineHeight: 1.4, marginBottom: "8px" }}>
              {frage.titel}{" "}
              <span style={{ fontSize: "13px", fontFamily: "var(--font-rubik), sans-serif", fontWeight: 400, color: "rgba(255,255,255,0.55)", letterSpacing: "0" }}>({frage.teil} · {frage.teilLabel})</span>
            </h2>
            <p style={{ fontSize: "14px", color: "#ffffff", lineHeight: 1.65, marginBottom: "12px" }}>
              {frageTexte.beschreibung}
            </p>
            {aktuelleFrageIndex === 0 && sichtbarkeit}
            {(istLetzte || beratungBegonnen) && auswahl}
            {(istLetzte || beratungBegonnen) && aiEnabled && (
              <DatenschutzHinweis variante="ausfuehrlich" {...datenschutz}
                style={{ fontSize: "12px", color: "rgba(255,255,255,0.8)", lineHeight: 1.65, margin: "0 0 24px" }} />
            )}
            <button type="button" className="btn-ghost"
              onClick={() => weiter(nachUeberspringen)}
              style={{ width: "100%", marginBottom: "18px", padding: "11px 16px", display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "4px 12px", background: "rgba(100,210,180,0.07)", border: "1px dashed #64d2b4", borderRadius: "4px", color: "#64d2b4", fontSize: "14px", cursor: "pointer" }}>
              <span>Kann ich nicht beurteilen</span>
              <strong>Überspringen{istLetzte ? ohneWeitereAntwort ? " und zu den Angaben" : " und zur Auswertung" : ""} →</strong>
            </button>
            {ohneWeitereAntwort && !beantwortet && (
              <p style={{ fontSize: "14px", color: "#ffffff", marginBottom: "16px" }}>Für eine Auswertung beantworten Sie bitte mindestens eine Frage.</p>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "16px" }}>
              {frageTexte.optionen.map((option, idx) => {
                const ausgewaehlt = gewaehlteAntwort === idx;
                return (
                  <button
                    key={idx}
                    aria-pressed={ausgewaehlt}
                    onClick={() => {
                      if (antworten[frage.id] === idx) return;
                      if (antworten[frage.id] === undefined) melde?.(`frage:${frage.nummer}`);
                      beratung.verwerfeAuswertung();
                      if (skips.includes(frage.id)) setSkips(skips.filter(id => id !== frage.id));
                      setAntworten((p) => ({ ...p, [frage.id]: idx }));
                    }}
                    className={`answer-option${ausgewaehlt ? " selected" : ""}`}
                    style={{ textAlign: "left", padding: "13px 16px", border: "1px solid rgba(255,255,255,0.2)", outline: ausgewaehlt ? "2px solid #ffffff" : "none", outlineOffset: "-1px", borderRadius: "4px", background: ausgewaehlt ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)", color: "#ffffff", fontSize: "14px", lineHeight: 1.5, cursor: "pointer" }}
                  >
                    <span style={{ fontWeight: 700, opacity: ausgewaehlt ? 1 : 0.65, marginRight: "10px", fontSize: "11px" }}>{ausgewaehlt ? <Symbol name="haken" /> : idx + 1}</span>
                    {option}
                  </button>
                );
              })}
            </div>
            <p id="antwort-hinweis" style={{ fontSize: "14px", color: "#ffffff", lineHeight: 1.6, marginBottom: "12px" }}>
              {beantwortet ? "Ihre Antwort ist ausgewählt. Sie können sie noch ändern." : "Wählen Sie eine Antwort aus oder überspringen Sie die Frage."}
            </p>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
              <button
                onClick={() => aktuelleFrageIndex === 0 ? goToPhase("kontext") : setAktuelleFrageIndex((i) => i - 1)}
                className="btn-ghost"
                style={{ padding: "10px 12px", background: "none", border: "1px solid rgba(100,210,180,0.5)", borderRadius: "4px", color: "#64d2b4", fontSize: "13px", cursor: "pointer" }}
              >
                ← {aktuelleFrageIndex === 0 ? "Zu den Angaben" : "Vorige Frage"}
              </button>
              <button
                disabled={!beantwortet}
                aria-describedby="antwort-hinweis"
                onClick={() => weiter()}
                className="btn-primary"
                style={{ padding: "10px 12px", background: beantwortet ? "#64d2b4" : "rgba(255,255,255,0.1)", color: beantwortet ? "#00115a" : "rgba(255,255,255,0.3)", border: "none", borderRadius: "4px", fontSize: "14px", fontWeight: 700, cursor: beantwortet ? "pointer" : "not-allowed", marginLeft: "auto" }}
              >
                {istLetzte ? "Zur Auswertung" : "Nächste Frage"} →
              </button>
            </div>
            {beratungBegonnen && (
              <button onClick={() => goToPhase("chat")} className="btn-text"
                style={{ marginTop: "20px", background: "none", border: "none", padding: "8px 0", color: "#64d2b4", fontSize: "14px", cursor: "pointer" }}>
                Zurück zur Beratung →
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---- ERGEBNIS ----
  if (phase === "ergebnis" && scoreResult) {
    const uebersprungen = scoreResult.gesamtFragen - scoreResult.beantworteteFragen;
    const zurBeratung = () => goToPhase("chat");
    const beratungKnopfStil: React.CSSProperties = { padding: "12px 22px", background: "#64d2b4", color: "#00115a", border: "none", borderRadius: "4px", fontSize: "14px", fontWeight: 700, cursor: "pointer", flexShrink: 0 };
    return (
      <div style={{ minHeight: "100vh", background: "#00115a", fontFamily: "var(--font-rubik), sans-serif" }}>
        {konfliktLeiste}
        <div className="check-kopf" style={{ padding: "16px 32px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <LogoLink />
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            {kommune && <span className="kopf-breit" style={{ fontSize: "13px", color: "rgba(255,255,255,0.7)" }}>{kommune}</span>}
            <span className="kopf-breit" style={{ fontSize: "12px", color: "#64d2b4", fontWeight: 600 }}>{EBENEN[ebene].kurzLabel}</span>
            {kontoLink}
          </div>
          {kopfSchmal}
        </div>

        <div className={`${radarStil.ergebnis}${zeigeBeratung ? " mit-beratung-leiste" : ""}`}>
          {auswahl}
          {hinweisWiederholen && (
            <DatenschutzHinweis variante="ausfuehrlich" {...datenschutz}
              style={{ fontSize: "12px", color: "rgba(255,255,255,0.8)", lineHeight: 1.65, margin: "0 0 28px" }} />
          )}
          {fragebogenVersion !== FRAGEBOGEN_VERSION && (
            <p style={{ color: "#ffd495", marginBottom: 20 }}>Die Antworten stammen aus einer anderen Fragebogenfassung. Diese Auswertung verwendet die heutigen Regeln und ist mit dem damaligen Ergebnis nicht vergleichbar.</p>
          )}
          {vorherigeId && bewertungId && (
            <button type="button" className="btn-primary" style={{ ...beratungKnopfStil, marginBottom: 20 }} disabled={speicher.status === "speichert"}
              onClick={async () => {
                if (await speicher.sichereStand()) router.push(`/konto/vergleich?a=${encodeURIComponent(vorherigeId)}&b=${encodeURIComponent(bewertungId)}`);
              }}>
              Mit vorheriger Bewertung vergleichen →
            </button>
          )}
          {/* Gesamt-Score */}
          <h2 style={{ fontSize: "14px", fontWeight: 600, color: "#ffffff", letterSpacing: "0.06em", marginBottom: "14px" }}>
            Gesamtergebnis
          </h2>
          <div style={{ background: "rgba(160,135,255,0.15)", border: "1px solid rgba(160,135,255,0.35)", borderRadius: "4px", overflow: "hidden", marginBottom: "28px" }}>
            <div className={radarStil.uebersicht}>
              <div>
                <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginBottom: "14px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "44px", fontWeight: 800, color: gesamtFarbe.dot, lineHeight: 1 }}>{scoreResult.prozent}%</span>
                  <span style={{ fontSize: "16px", color: "#ffffff", fontWeight: 400 }}>ist Ihr Modernisierungsreifegrad</span>
                </div>
                <div style={{ fontSize: "13px", color: "#ffffff", marginBottom: "6px" }}>
                  {scoreResult.gesamtScore} von {scoreResult.maxScore} erreichbaren Punkten
                </div>
                <div style={{ fontSize: "13px", color: "rgba(255,255,255,0.85)", marginBottom: "10px" }}>
                  {scoreResult.beantworteteFragen} von {scoreResult.gesamtFragen} Fragen beantwortet · <span style={{ whiteSpace: "nowrap" }}>{uebersprungen} übersprungen</span>
                  {uebersprungen > 0 && <p>Der Prozentwert bezieht sich nur auf die beantworteten Fragen. Für die Reifegradstufe gelten feste Punktgrenzen.</p>}
                </div>
                <div style={{ height: "6px", background: "rgba(255,255,255,0.1)", borderRadius: "3px" }}>
                  <div style={{ height: "100%", width: `${scoreResult.prozent}%`, background: gesamtFarbe.dot, borderRadius: "3px" }} />
                </div>
              </div>
              <Radar score={scoreResult} />
            </div>
            <button
              aria-expanded={gesamtOffen}
              onClick={() => setGesamtOffen(o => !o)}
              style={{ width: "100%", padding: "14px 32px", background: "none", border: "none", borderTop: "1px solid rgba(255,255,255,0.08)", cursor: "pointer", textAlign: "left", display: "flex", flexWrap: "wrap", gap: "8px 12px", alignItems: "center", justifyContent: "space-between" }}
            >
              <span style={{ fontSize: "13px", fontWeight: 600, color: "#ffffff" }}>Gesamteinschätzung</span>
              <span style={{ fontSize: "13px", color: "#64d2b4" }}><AufklappText offen={gesamtOffen} /></span>
            </button>
            {gesamtOffen && (
              <div style={{ padding: "14px 32px 24px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                <div style={{ fontSize: "13px", color: "#ffffff", lineHeight: 1.8 }}>
                  {generiereEinschaetzung(scoreResult)}
                </div>
              </div>
            )}
          </div>

          {/* The advice is the core of the tool: explain it right below the result, before the details.
              Narrow and short screens also keep the button in the bar fixed to the bottom edge (globals.css). */}
          {zeigeBeratung && (
            <div className={radarStil.beratung} style={{ background: "rgba(100,210,180,0.12)", border: "1px solid rgba(100,210,180,0.45)", borderRadius: "4px", padding: "24px 28px", marginBottom: "36px" }}>
              <div style={{ fontSize: "12px", fontWeight: 700, color: "#64d2b4", letterSpacing: "0.06em", marginBottom: "8px" }}>Ihr nächster Schritt</div>
              <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#ffffff", lineHeight: 1.35, margin: "0 0 8px" }}>
                {aiEnabled ? "Finden Sie heraus, was Sie jetzt tun können" : "Ihre Beratung ist pausiert"}
              </h2>
              <p style={{ fontSize: "14px", color: "#ffffff", lineHeight: 1.6, margin: "0 0 18px" }}>
                {aiEnabled
                  ? "Im Gespräch mit der KI-Beratung stellen Sie einen Maßnahmenkatalog für Ihre Verwaltung zusammen: passende Maßnahmen für Ihren Stand, jeweils mit einem ersten Schritt, den Sie direkt angehen können. Den Katalog nehmen Sie als PDF mit."
                  : "Sie können Ihre bisherige Beratung ansehen, ohne die KI einzuschalten."}
              </p>
              <button onClick={zurBeratung} className="btn-primary" style={beratungKnopfStil}>
                {beratungBegonnen ? "Zurück zur Beratung" : "Beratung starten"} →
              </button>
            </div>
          )}

          {/* Bereiche */}
          <h2 style={{ fontSize: "14px", fontWeight: 600, color: "#ffffff", letterSpacing: "0.06em", marginBottom: "14px" }}>
            Einschätzung nach Bereichen
          </h2>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "24px" }}>
            {(Object.keys(KATEGORIEN) as Kategorie[]).map((kat) => {
              const ks = scoreResult.kategorieScores[kat];
              const farbe = getFarbe(ks.prozent);
              const text = erklaerungen[kat];
              const laed = erklaerungLaed[kat];
              const offen = aufgeklappt[kat] ?? false;
              const { beantwortet, gesamt } = ks;
              const alleUebersprungen = beantwortet === 0;
              const teilweiseUebersprungen = beantwortet > 0 && beantwortet < gesamt;

              return (
                <div key={kat} style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "4px", overflow: "hidden" }}>
                  <button
                    aria-expanded={offen}
                    onClick={() => setAufgeklappt((p) => ({ ...p, [kat]: !offen }))}
                    style={{ width: "100%", padding: "18px 22px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
                      <div style={{ flex: "1 1 190px" }}>
                        <div style={{ fontSize: "14px", fontWeight: 700, color: "#ffffff" }}>{KATEGORIEN[kat].label}</div>
                        {alleUebersprungen && (
                          <div style={{ fontSize: "12px", color: "#ffffff", marginTop: "3px" }}>
                            Keine Fragen beantwortet
                          </div>
                        )}
                        {teilweiseUebersprungen && (
                          <div style={{ fontSize: "12px", color: "#ffffff", marginTop: "3px" }}>
                            {beantwortet} von {gesamt} Fragen beantwortet
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                        {alleUebersprungen ? (
                          <span style={{ fontSize: "12px", color: "#ffffff" }}>keine Auswertung</span>
                        ) : (
                          <div style={{ textAlign: "right" }}>
                            <span style={{ fontSize: "18px", fontWeight: 800, color: farbe.dot }}>{ks.prozent}%</span>
                            <span style={{ fontSize: "11px", color: "#ffffff", marginLeft: "6px" }}>{ks.score}/{ks.max}</span>
                          </div>
                        )}
                        <span style={{ fontSize: "13px", color: "#64d2b4" }}><AufklappText offen={offen} details /></span>
                      </div>
                    </div>
                    {!alleUebersprungen && (
                      <div style={{ height: "3px", background: "rgba(255,255,255,0.1)", borderRadius: "2px" }}>
                        <div style={{ height: "100%", width: `${ks.prozent}%`, background: farbe.dot, borderRadius: "2px" }} />
                      </div>
                    )}
                  </button>

                  {offen && (
                    <div style={{ padding: "0 22px 18px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                      <div style={{ paddingTop: "14px" }}>
                        {alleUebersprungen ? (
                          <div style={{ fontSize: "13px", color: "#ffffff" }}>
                            Fragen nicht beantwortet — keine Auswertung vorliegend.
                          </div>
                        ) : !aiEnabled ? (
                          <div style={{ fontSize: "13px", color: "#ffffff" }}>
                            Ihr Ergebnis beruht auf den beantworteten Fragen. Eine KI-Einschätzung ist hier nicht verfügbar.
                          </div>
                        ) : laed ? (
                          <div style={{ fontSize: "13px", color: "#ffffff", fontStyle: "italic" }}>
                            Einschätzung wird geladen...
                          </div>
                        ) : text ? (
                          <div style={{ fontSize: "13px", color: "#ffffff", lineHeight: 1.75 }}>
                            {text}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Navigation zurück + Export */}
          <div style={{ marginBottom: "24px", display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              onClick={zurueckZuFragen}
              className="btn-ghost"
              style={{ background: "none", border: "1px solid rgba(100,210,180,0.5)", borderRadius: "4px", padding: "10px 16px", fontSize: "13px", color: "#64d2b4", cursor: "pointer" }}
            >
              ← Zurück zu den Reifegradfragen
            </button>
            <button
              disabled={exportLaed}
              onClick={async () => {
                setExportFehler(null);
                setExportLaed(true);
                try {
                  if (stand) {
                    await exportiereErgebnis(stand, erklaerungen, produktname);
                    melde?.("export");
                  }
                }
                catch { setExportFehler("PDF konnte nicht erstellt werden. Bitte versuchen Sie es erneut."); }
                finally { setExportLaed(false); }
              }}
              className="btn-ghost"
              style={{ background: "none", border: "1px solid rgba(100,210,180,0.5)", borderRadius: "4px", padding: "10px 16px", fontSize: "13px", color: "#64d2b4", cursor: exportLaed ? "wait" : "pointer", opacity: exportLaed ? 0.6 : 1 }}
            >
              {exportLaed ? "Erstelle PDF…" : "↓ Ergebnis als PDF herunterladen"}
            </button>
            {speicherKnopf()}
          </div>
          {Object.values(erklaerungLaed).some(Boolean) && (
            <p style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "4px" }}>KI-Erläuterungen werden noch geladen — kurz warten für vollständigen Export.</p>
          )}
          {exportFehler && <p role="alert" style={{ fontSize: "12px", color: "#f87171", marginTop: "8px" }}>{exportFehler}</p>}

          {!zeigeBeratung && (
            <p style={{ fontSize: "14px", color: "#ffffff", lineHeight: 1.6 }}>
              Ihre Auswertung ist vollständig. KI-Beratung und Maßnahmenkatalog sind ausgeschaltet.
            </p>
          )}
        </div>
        {zeigeBeratung && (
          <div className="beratung-leiste">
            <button onClick={zurBeratung} className="btn-primary" style={{ ...beratungKnopfStil, width: "100%" }}>
              {beratungBegonnen ? "Zurück zur Beratung" : "Beratung starten"} →
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---- CHAT ----
  if (phase === "chat") {
    const letzte = messages.at(-1);
    return (
      <div className="chat-seite" style={{ background: "#00115a", display: "flex", flexDirection: "column", fontFamily: "var(--font-rubik), sans-serif" }}>
        {konfliktLeiste}
        {/* Header */}
        <div style={{ padding: "12px 20px 10px", flexWrap: "wrap", gap: "4px", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div>
            <LogoLink />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            {kommune && <span className="chat-kopf-detail" style={{ fontSize: "12px", color: "rgba(255,255,255,0.7)" }}>{kommune}</span>}
            <span className="chat-kopf-detail" style={{ fontSize: "11px", color: "#64d2b4", fontWeight: 600 }}>{EBENEN[ebene].kurzLabel}</span>
            {speicherKnopf(true)}
            {konto.mitglied && kontoLink}
          </div>
        </div>

        {/* Mobile Tab-Bar */}
        <div className="mobile-tabs" style={{ display: "none", borderBottom: "1px solid rgba(255,255,255,0.08)", flexShrink: 0 }}>
          <div style={{ display: "flex" }}>
            {(["chat", "katalog"] as const).map((tab) => (
              <button
                key={tab}
                aria-pressed={mobileTab === tab}
                onClick={() => setMobileTab(tab)}
                style={{
                  flex: 1,
                  padding: "10px",
                  fontSize: "13px",
                  fontWeight: 600,
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  borderBottom: mobileTab === tab ? "2px solid #a087ff" : "2px solid transparent",
                  color: mobileTab === tab ? "#ffffff" : "rgba(255,255,255,0.8)",
                }}
              >
                {tab === "chat" ? <><Symbol name="bearbeiten" /> Beratung</> : (
                  <span aria-live="polite">
                    <Symbol name="liste" /> Maßnahmen{katalog ? ` (${katalog.massnahmen.length})` : ""}
                    {katalogLoading ? " …" : katalogUpdated ? <> <Symbol name="haken" /></> : null}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Inhalt */}
        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>

          {/* Chat Panel */}
          <div className={`chat-panel${mobileTab === "katalog" ? " mobile-hidden" : ""}`} style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
            <div style={{ flex: 1, overflowY: "auto", padding: "16px 16px" }}>
              <div style={{ maxWidth: "580px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "14px" }}>
                {aiEnabled && messages.length === 0 && !chatLaed && (
                  <div style={{ textAlign: "center", padding: "24px 0" }}>
                    <p style={{ fontSize: "15px", fontWeight: 700, color: "#ffffff", marginBottom: "6px" }}>Ihr Maßnahmenkatalog entsteht im Gespräch.</p>
                    <p style={{ fontSize: "13px", color: "#ffffff", maxWidth: "320px", margin: "0 auto", lineHeight: 1.6 }}>
                      Im Gespräch verfeinern wir ihn gemeinsam — je mehr ich über Ihre Situation erfahre, desto konkreter werden die Maßnahmen.
                    </p>
                  </div>
                )}
                {messages.map((m, i) => {
                  // While an incomplete reply is continued, it is the last message and shows the stream.
                  const wirdFortgesetzt = chatLaed && m.unvollstaendig && i === messages.length - 1;
                  if (m.role === "assistant") {
                    if (m.rueckfrage) {
                      const { frage, optionen } = m.rueckfrage;
                      const istLetzte = i === messages.length - 1;
                      const intro = einleitung(m);
                      const bubble = (children: React.ReactNode) => (
                        <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                          <HexAvatar />
                          <div style={{ minWidth: 0, maxWidth: "85%", padding: "10px 14px", background: "rgba(160,135,255,0.12)", border: "1px solid rgba(160,135,255,0.5)", borderRadius: "4px 12px 12px 12px", color: "#ffffff", fontSize: "12px", lineHeight: 1.6 }}>
                            {children}
                          </div>
                        </div>
                      );
                      const fadeIn = { animation: "msgFadeIn 0.2s ease both" };
                      return (
                        <React.Fragment key={i}>
                          {intro && <div style={fadeIn}>{bubble(<div className="prose prose-sm" style={{ maxWidth: "none", fontSize: "12px", lineHeight: 1.6 }}><BeratungText stand={stand}>{intro}</BeratungText></div>)}</div>}
                          <div style={{ ...fadeIn, animationDelay: intro ? "0.1s" : "0s" }}>{bubble(
                            <>
                              <p style={{ fontWeight: 600, margin: "0 0 10px" }}>{frage.trim()}</p>
                              {aiEnabled && istLetzte && (
                                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                  {optionen.map((opt, oi) => (
                                    <button key={oi} onClick={() => sendMessage(opt)} className="btn-chip"
                                      style={{ padding: "8px 14px", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", fontSize: "13px", color: "#ffffff", cursor: "pointer", textAlign: "left" }}>
                                      {opt} →
                                    </button>
                                  ))}
                                  <button type="button" className="btn-text" onClick={() => { setKatalogFeedback(false); chatFeld.current?.focus(); }}
                                    style={{ fontSize: "13px", color: "#64d2b4", padding: "6px", textAlign: "left", cursor: "pointer" }}>
                                    <Symbol name="bearbeiten" /> Eigene Antwort schreiben
                                  </button>
                                </div>
                              )}
                            </>
                          )}</div>
                        </React.Fragment>
                      );
                    }
                  }
                  return (
                  <div key={i} style={{ display: "flex", flexDirection: m.role === "user" ? "row-reverse" : "row", gap: "10px", alignItems: "flex-start" }}>
                    {m.role === "assistant" && <HexAvatar />}
                    <div style={{ minWidth: 0, maxWidth: "85%", padding: "10px 14px", borderRadius: m.role === "user" ? "12px 12px 4px 12px" : "4px 12px 12px 12px", background: m.role === "user" ? "rgba(255,255,255,0.15)" : "rgba(160,135,255,0.12)", color: "#ffffff", fontSize: "12px", lineHeight: 1.6, border: m.role === "user" ? "1px solid rgba(255,255,255,0.4)" : "1px solid rgba(160,135,255,0.5)" }}>
                      {m.role === "assistant" ? (
                        <>
                          <div className="prose prose-sm" style={{ maxWidth: "none", fontSize: "12px", lineHeight: 1.6 }}>
                            <BeratungText stand={stand}>{wirdFortgesetzt ? streamContent ?? sichtbarerText(m) : sichtbarerText(m)}</BeratungText>
                          </div>
                          {m.unvollstaendig && (
                            <div role="status" style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px solid rgba(255,255,255,0.15)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", color: "rgba(255,255,255,0.8)" }}>
                              {wirdFortgesetzt ? <span>Die Antwort wird fortgesetzt …</span> : (
                                <>
                                  <span>Die Antwort ist unvollständig.</span>
                                  {aiEnabled && !chatLaed && i === fortsetzbareAntwort(messages) && (
                                    <button type="button" onClick={() => { void beratung.fortsetzen(); }} className="btn-ghost"
                                      style={{ padding: "4px 10px", background: "none", border: "1px solid rgba(100,210,180,0.5)", borderRadius: "4px", color: "#64d2b4", fontSize: "12px", cursor: "pointer" }}>
                                      Antwort fortsetzen →
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </>
                      ) : <span style={{ whiteSpace: "pre-wrap" }}>{m.content}</span>}
                    </div>
                  </div>
                  );
                })}
                {chatLaed && !messages.at(-1)?.unvollstaendig && (
                  <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                    <HexAvatar />
                    <div style={{ minWidth: 0, maxWidth: "85%", padding: "10px 14px", background: "rgba(160,135,255,0.12)", border: "1px solid rgba(160,135,255,0.5)", borderRadius: "4px 12px 12px 12px", color: "#ffffff", fontSize: "12px", lineHeight: 1.6 }}>
                      {(() => {
                        return displayedStream ? (
                        <div className="prose prose-sm" style={{ maxWidth: "none", fontSize: "12px", lineHeight: 1.6 }}>
                          <BeratungText stand={stand}>{displayedStream}</BeratungText>
                        </div>
                        ) : (
                        <div style={{ display: "flex", gap: "5px", alignItems: "center", padding: "2px 0" }}>
                          {[0, 1, 2].map((i) => (
                            <svg key={i} width="10" height="11" viewBox="0 0 10 11" fill="none" style={{ animation: `hexBounce 1.2s ease-in-out infinite ${i * 0.18}s` }}>
                              <path d="M5 0.5 L9.33 2.75 L9.33 7.25 L5 9.5 L0.67 7.25 L0.67 2.75 Z" fill="#a087ff" opacity="0.85" />
                            </svg>
                          ))}
                        </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
                {aiEnabled && katalog && !katalogFeedback && !chatLaed && !katalogLoading && !katalogError
                  && !letzte?.rueckfrage && !letzte?.unvollstaendig && !letzte?.error && (
                  <div role="status" style={{ fontSize: "13px", lineHeight: 1.5, color: "#ffffff", borderLeft: "3px solid #64d2b4", paddingLeft: "12px" }}>
                    {katalogUpdated && <strong style={{ color: "#64d2b4" }}><Symbol name="haken" /> Katalog aktualisiert. </strong>}
                    Passt der Entwurf zu Ihrer Situation?
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: "4px" }}>
                      <button type="button" className="btn-text nur-mobil" onClick={() => setMobileTab("katalog")}>Maßnahmen ansehen →</button>
                      <button type="button" className="btn-text" onClick={feedbackGeben}><Symbol name="bearbeiten" /> Änderungen vorschlagen</button>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            {aiEnabled && !chatLaed && !katalogFeedback && (() => {
              const letzteAssistentMsg = [...messages].reverse().find(m => m.role === "assistant");
              const istRueckfrage = letzteAssistentMsg?.rueckfrage;
              if (istRueckfrage) return null;

              const anzahl = messages.filter(m => m.role === "user").length;
              let vorschlaege: string[] = [];
              if (anzahl === 0) {
                vorschlaege = [
                  "Womit sollte ich anfangen?",
                  "Was kann ich in meiner Position heute schon tun?",
                  "Wie überzeuge ich meine Leitung?",
                ];
              } else if (anzahl <= 2) {
                vorschlaege = [
                  "Was kann ich konkret diese Woche angehen?",
                  "Wozu kann ich andere in meiner Verwaltung bewegen?",
                  "Gibt es ähnliche Kommunen von denen ich lernen kann?",
                ];
              } else if (anzahl <= 5) {
                vorschlaege = [
                  "Was fehlt im Maßnahmenkatalog noch?",
                  "Gibt es bereits umgesetzte Lösungen die ich nachnutzen kann?",
                  "Wie erkenne ich ob eine Maßnahme wirklich wirkt?",
                ];
              } else {
                vorschlaege = [
                  "Was haben wir noch nicht besprochen?",
                  "Wie priorisiere ich bei knappen Ressourcen?",
                  "Wie nehme ich mein Team mit bei Veränderungen?",
                ];
              }

              return (
                <div style={{ padding: "0 16px 8px" }}>
                  <div style={{ maxWidth: "580px", margin: "0 auto", display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    {vorschlaege.map((v, vi) => (
                      <button key={v} onClick={() => sendMessage(v)} className={`btn-chip${vi > 0 ? " suggestion-extra" : ""}`} style={{ padding: "6px 12px", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "16px", fontSize: "12px", color: "#ffffff", cursor: "pointer" }}>
                        {v} →
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div style={{ padding: "10px 16px 16px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <div style={{ maxWidth: "580px", margin: "0 auto" }}>
                {auswahl}
                {aktiv && <Dokumente key={aktiv.id} anbieter={aktiv.name} dokumente={dokumente} setzen={beratung.setzeDokumente} gesperrt={chatLaed} />}
                {!aiEnabled && <p style={{ fontSize: "13px", color: "#fff", marginBottom: "8px" }}>Die Beratung ist pausiert. Das bisherige Gespräch bleibt erhalten.</p>}
              </div>
              <div style={{ maxWidth: "580px", margin: "0 auto", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "flex-end" }}>
                <button
                  className="btn-ghost"
                  onClick={hatAntworten ? () => goToPhase("ergebnis") : zurueckZuFragen}
                  style={{ flexBasis: "100%", padding: "8px 14px", background: "none", border: "1px solid rgba(100,210,180,0.5)", borderRadius: "4px", color: "#64d2b4", fontSize: "13px", cursor: "pointer" }}
                >
                  {hatAntworten ? "← Zur Auswertung" : "← Zum Fragebogen"}
                </button>
                {aiEnabled && katalogFeedback && (
                  <div style={{ flexBasis: "100%", display: "flex", justifyContent: "space-between", color: "#ffffff", fontSize: "13px", gap: "10px" }}>
                    <label htmlFor="chat-eingabe">Was soll sich im Katalog ändern?</label>
                    <button className="btn-text" onClick={() => setKatalogFeedback(false)} style={{ color: "#64d2b4", cursor: "pointer" }}>× Abbrechen</button>
                  </div>
                )}
                {aiEnabled && <ChatEingabe feld={chatFeld} wert={chatInput} onAendern={setChatInput} onSenden={() => sendMessage()} maxLaenge={MAX_EINGABE} />}
                {aiEnabled && <button
                  onClick={() => sendMessage()}
                  disabled={!chatInput.trim() || chatLaed}
                  className="btn-primary"
                  style={{ padding: "10px 18px", background: chatInput.trim() && !chatLaed ? "#64d2b4" : "rgba(255,255,255,0.1)", color: chatInput.trim() && !chatLaed ? "#00115a" : "rgba(255,255,255,0.3)", border: "none", borderRadius: "4px", fontSize: "14px", fontWeight: 700, cursor: chatInput.trim() && !chatLaed ? "pointer" : "not-allowed" }}
                >
                  Senden →
                </button>}
              </div>
              <DatenschutzHinweis variante="chat" {...datenschutz}
                style={{ maxWidth: "580px", margin: "8px auto 0", fontSize: "11px", lineHeight: 1.5, color: "rgba(255,255,255,0.75)", textAlign: "center" }} />
            </div>
          </div>

          {/* Resize Handle (Desktop only) */}
          <div
            className="resize-handle"
            onMouseDown={onResizeMouseDown}
            style={{ width: "5px", flexShrink: 0, cursor: "col-resize", background: "rgba(255,255,255,0.06)", borderLeft: "1px solid rgba(255,255,255,0.08)", borderRight: "1px solid rgba(255,255,255,0.08)", transition: "background 0.15s" }}
            onMouseEnter={e => (e.currentTarget.style.background = "rgba(160,135,255,0.3)")}
            onMouseLeave={e => { if (!resizingRef.current) e.currentTarget.style.background = "rgba(255,255,255,0.06)"; }}
          />

          {/* Katalog Panel */}
          <div className={`katalog-panel${mobileTab === "chat" ? " mobile-hidden" : ""}`} style={{ width: `${katalogWidth}px`, flexShrink: 0, background: "#ffffff", display: "flex", flexDirection: "column", overflowY: "auto" }}>
            <KatalogSidebar
              key={bewertungId}
              bewertungId={bewertungId}
              vorAuswahl={async () => { await speicher.sichereStand(); }}
              kontext={stand?.kontext}
              katalog={katalog}
              material={material}
              auftrag={materialAuftrag}
              materialFehler={materialFehler}
              erstellen={aiEnabled ? beratung.erstelleMaterial : undefined}
              loading={katalogLoading}
              aktualisiert={katalogUpdated}
              onFixieren={beratung.wechsleFixierung}
              onFeedback={aiEnabled ? feedbackGeben : undefined}
              onAktualisieren={aiEnabled ? () => { void beratung.refreshKatalog(); } : undefined}
              error={katalogError}
              chatHasMessages={aiEnabled && messages.length > 0}
              exportLaed={exportLaed}
              onExportieren={stand ? async () => {
                setExportFehler(null);
                setExportLaed(true);
                try {
                  await exportiereVollbericht(stand, erklaerungen, produktname);
                  melde?.("export");
                }
                catch { setExportFehler("PDF konnte nicht erstellt werden. Bitte versuchen Sie es erneut."); }
                finally { setExportLaed(false); }
              } : undefined}
            />
          </div>
        </div>

        <style>{`
          @keyframes msgFadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
          @keyframes bounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-6px); } }
          @keyframes hexBounce { 0%, 60%, 100% { transform: translateY(0) scale(1); opacity: 0.5; } 30% { transform: translateY(-7px) scale(1.15); opacity: 1; } }
          @keyframes hexOrbit3d { from { transform: rotateX(58deg) rotateZ(0deg); } to { transform: rotateX(58deg) rotateZ(-360deg); } }
          @keyframes spin { to { transform: rotate(360deg); } }
          @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
          .prose-sm, .prose-sm p, .prose-sm li, .prose-sm ul, .prose-sm ol,
          .prose-sm h1, .prose-sm h2, .prose-sm h3, .prose-sm strong, .prose-sm em { color: #ffffff !important; font-size: 12px !important; line-height: 1.6 !important; }
          .prose-sm p { margin: 0 0 5px !important; }
          .prose-sm ul { margin: 5px 0 !important; padding-left: 18px !important; }
          .prose-sm li { margin-bottom: 3px !important; }
          .prose-sm strong { font-weight: 700 !important; }
          /* Mobile browsers count their toolbars into 100vh; dvh keeps the input row visible. */
          .chat-seite { height: 100vh; height: 100dvh; }
          /* Long links and words wrap in the bubbles and the catalogue; the input may shrink so the send button stays visible. */
          .chat-panel, .katalog-panel { overflow-wrap: anywhere; }
          .chat-panel input, .chat-panel textarea { min-width: 0; }
          .chat-panel [role="status"] .btn-text { color: #64d2b4; cursor: pointer; text-decoration: underline; }
          .nur-mobil { display: none; }
          .chat-panel { overflow-y: auto; }
          .chat-panel > :first-child { min-height: 120px; }
          @media (max-width: 767px) {
            .mobile-tabs { display: block !important; position: sticky !important; top: 0 !important; z-index: 20 !important; }
            .katalog-panel { width: 100% !important; border-left: none !important; }
            .mobile-hidden { display: none !important; }
            .nur-mobil { display: inline; }
            .suggestion-extra { display: none !important; }
            .resize-handle { display: none !important; }
            .chat-kopf-detail { display: none !important; }
          }
        `}</style>
      </div>
    );
  }

  return null;
}
