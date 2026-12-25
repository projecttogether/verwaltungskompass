"use client";

import { useState } from "react";
import { useProduktname } from "@/components/marke";
import { BerichtWerte } from "./bericht-werte";
import { KatalogAnsicht } from "./katalog-ansicht";
import { MAX_BEWERTUNGEN_IM_BERICHT, type Bericht as BerichtDaten, type BerichtAuswahl, type BerichtText } from "@/lib/bericht";
import type { KiOption } from "@/lib/ki-auswahl";
import { formatiereDatum, formatiereDatumZeit, kontoBrowser } from "@/lib/konto-browser";
import { MIN_BEITRAEGE, type Modus } from "@/lib/organisation";
import * as stil from "./stil";

type Freigabe = { id: string; email: string; einheit: string; geteiltAm: string; ebene: string };
const LEER = { einheit: "", person: "", von: "", bis: "" };
const optionStil = { background: stil.farben.blau };

/** Selection, computed report, optional AI text and PDF. Nothing of it is stored. */
export function Bericht({ id, modus, einheiten, freigaben, optionen }: {
  id: string; modus: Modus; einheiten: { id: string | null; name: string }[]; freigaben: Freigabe[]; optionen: KiOption[];
}) {
  const anonym = modus === "anonym";
  const produktname = useProduktname();
  const [filter, setFilter] = useState(LEER);
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string | null>>(new Set());
  const [anbieter, setAnbieter] = useState(optionen[0]?.id);
  const [stand, setStand] = useState<{ auswahl: BerichtAuswahl; bericht: BerichtDaten; text: BerichtText | null } | null>(null);
  const [laedt, setLaedt] = useState<"bericht" | "ki" | "pdf" | null>(null);
  const [fehler, setFehler] = useState("");

  const gefiltert = freigaben.filter(f => {
    // The day shown in the list, in the format of a date input.
    const tag = formatiereDatum(f.geteiltAm).split(".").reverse().join("-");
    return (!filter.einheit || f.einheit === filter.einheit) && (!filter.person || f.email === filter.person)
      && (!filter.von || tag >= filter.von) && (!filter.bis || tag <= filter.bis);
  });
  const zeilen = anonym ? einheiten.map(e => ({ id: e.id, text: e.name }))
    : gefiltert.map(f => ({ id: f.id as string | null, text: `${f.email} · ${f.einheit} · ${formatiereDatumZeit(f.geteiltAm)} · ${f.ebene}` }));
  const gewaehlt = zeilen.map(z => z.id).filter(z => !abgewaehlt.has(z));

  // A shown report always matches the selection above it, so the selection is locked during a request.
  function aendere(neu: () => void) { neu(); setStand(null); setFehler(""); }
  function schalte(zeile: string | null) {
    const neu = new Set(abgewaehlt);
    if (!neu.delete(zeile)) neu.add(zeile);
    aendere(() => setAbgewaehlt(neu));
  }
  async function tue(was: NonNullable<typeof laedt>, arbeit: () => Promise<void>) {
    setLaedt(was);
    setFehler("");
    try { await arbeit(); } catch (e) { setFehler(e instanceof Error ? e.message : "Bitte versuchen Sie es erneut."); }
    setLaedt(null);
  }
  const erstelle = () => tue("bericht", async () => {
    const auswahl: BerichtAuswahl = anonym ? { id, modus: "anonym", einheiten: gewaehlt } : { id, modus: "namentlich", bewertungen: gewaehlt as string[] };
    setStand({ auswahl, bericht: await kontoBrowser.bericht(auswahl), text: null });
  });
  const entwirf = () => tue("ki", async () => {
    const { bericht, text } = await kontoBrowser.berichtText(stand!.auswahl, anbieter!);
    // Shares may have changed since; numbers and text must describe the same assessments.
    setStand(alt => alt && { ...alt, bericht, text });
  });
  const speicherePdf = () => tue("pdf", async () => {
    const { exportiereBericht } = await import("./bericht-pdf");
    await exportiereBericht(stand!.bericht, stand!.text, produktname);
  });

  const feld = (name: keyof typeof LEER, label: string, eingabe: { type: "date" } | { werte: string[] }) => (
    <label style={stil.label}>{label}
      {"werte" in eingabe ? (
        <select value={filter[name]} disabled={!!laedt} onChange={e => aendere(() => setFilter({ ...filter, [name]: e.target.value }))} style={stil.eingabe}>
          <option value="" style={optionStil}>Alle</option>
          {eingabe.werte.map(w => <option key={w} value={w} style={optionStil}>{w}</option>)}
        </select>
      ) : <input type="date" value={filter[name]} disabled={!!laedt} onChange={e => aendere(() => setFilter({ ...filter, [name]: e.target.value }))} style={{ ...stil.eingabe, colorScheme: "dark" }} />}
    </label>
  );
  const eindeutig = (werte: string[]) => [...new Set(werte)].sort((a, b) => a.localeCompare(b, "de"));
  const anbieterName = optionen.find(o => o.id === anbieter)?.name;

  if (!zeilen.length && !freigaben.length) {
    return <p style={{ ...stil.karte, ...stil.text }}>{anonym
      ? `Noch keine Auswertung verfügbar. Pro Einheit und Bereich sind mindestens ${MIN_BEITRAEGE} Beiträge erforderlich.`
      : "Noch keine Freigaben."}</p>;
  }
  return (
    <>
      <section aria-labelledby="auswahl" style={{ ...stil.karte, ...stil.text, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
        <h2 id="auswahl" style={{ ...stil.abschnittTitel, margin: 0 }}>Auswahl</h2>
        {anonym ? (
          <p>Der Bericht enthält nur Einheiten mit mindestens {MIN_BEITRAEGE} Beiträgen und nur Durchschnittswerte. Eine Auswahl nach Zeitraum oder Person gibt es in anonymen Organisationen nicht, weil sich damit einzelne Mitglieder erkennen ließen.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 12 }}>
            {feld("einheit", "Einheit", { werte: eindeutig(freigaben.map(f => f.einheit)) })}
            {feld("person", "Person", { werte: eindeutig(freigaben.map(f => f.email)) })}
            {feld("von", "Freigegeben ab", { type: "date" })}
            {feld("bis", "Freigegeben bis", { type: "date" })}
          </div>
        )}
        <fieldset disabled={!!laedt} style={{ maxHeight: 320, overflowY: "auto" }}>
          <legend style={stil.label}>{anonym ? "Einheiten" : "Bewertungen"} · {gewaehlt.length} von {zeilen.length} ausgewählt</legend>
          {zeilen.map(z => (
            <label key={z.id ?? ""} style={{ display: "block", padding: "4px 0" }}>
              <input type="checkbox" checked={!abgewaehlt.has(z.id)} onChange={() => schalte(z.id)} /> {z.text}
            </label>
          ))}
          {!zeilen.length && <p>Keine Bewertung passt zu diesen Filtern.</p>}
        </fieldset>
        {gewaehlt.length > MAX_BEWERTUNGEN_IM_BERICHT && !anonym && <p>Ein Bericht umfasst höchstens {MAX_BEWERTUNGEN_IM_BERICHT} Bewertungen. Bitte grenzen Sie die Auswahl ein.</p>}
        <button type="button" className="btn-primary" style={{ ...stil.knopfPrimaer, justifySelf: "start", opacity: gewaehlt.length ? 1 : 0.5 }}
          disabled={!!laedt || !gewaehlt.length || (!anonym && gewaehlt.length > MAX_BEWERTUNGEN_IM_BERICHT)} onClick={erstelle}>
          {laedt === "bericht" ? "Bericht wird berechnet …" : "Bericht erstellen →"}
        </button>
        {fehler && !stand && <p role="alert" style={stil.fehlerText}>{fehler}</p>}
      </section>
      {stand && <>
        <BerichtWerte bericht={stand.bericht} />
        <section aria-labelledby="ki-text" style={{ ...stil.karte, ...stil.text }}>
          <h2 id="ki-text" style={stil.abschnittTitel}>Zusammenfassung und Maßnahmen</h2>
          {stand.text ? <>
            <p style={stil.klein}>{stand.text.katalog.disclaimer}</p>
            <h3 style={{ ...stil.label, marginTop: 14 }}>Gemeinsamkeiten</h3>
            <ul style={{ listStyle: "disc", paddingLeft: 20 }}>{stand.text.gemeinsamkeiten.map((s, i) => <li key={i}>{s}</li>)}</ul>
            {stand.text.unterschiede.length > 0 && <>
              <h3 style={{ ...stil.label, marginTop: 14 }}>Unterschiede zwischen den Einheiten</h3>
              <ul style={{ listStyle: "disc", paddingLeft: 20 }}>{stand.text.unterschiede.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </>}
            <h3 style={{ ...stil.label, marginTop: 14 }}>Gemeinsamer Maßnahmenkatalog</h3>
            <KatalogAnsicht katalog={stand.text.katalog} />
          </> : !stand.bericht.gesamt.anzahl ? <p>Die ausgewählten Bewertungen stammen aus einer anderen Fragebogenversion. Ohne vergleichbare Werte gibt es nichts zusammenzufassen.</p> : anbieter ? <div style={{ display: "grid", justifyItems: "start", gap: 12 }}>
            <p>Die KI fasst Gemeinsamkeiten und Unterschiede zusammen und entwirft einen Maßnahmenkatalog. {anbieterName} erhält dafür den Namen der Organisation, die Namen der Einheiten, die Durchschnittswerte dieses Berichts, die Zahl der Bewertungen und Ihre Angaben zur Kommune. E-Mail-Adressen, einzelne Antworten und Kataloge der Mitglieder gehen nicht an den Anbieter.</p>
            {optionen.length > 1 && <label style={{ ...stil.label, width: "min(100%, 320px)" }}>KI-Anbieter
              <select value={anbieter} disabled={!!laedt} onChange={e => setAnbieter(e.target.value as typeof anbieter)} style={stil.eingabe}>
                {optionen.map(o => <option key={o.id} value={o.id} style={optionStil}>{o.name}</option>)}
              </select>
            </label>}
            <button type="button" className="btn-ghost" style={stil.knopfRahmen} disabled={!!laedt} onClick={entwirf}>
              {laedt === "ki" ? "Entwurf wird erstellt, das kann einige Minuten dauern …" : "Mit KI entwerfen →"}
            </button>
          </div> : <p>Hier ist keine KI eingerichtet. Der Bericht enthält die berechneten Werte.</p>}
        </section>
        <section style={{ ...stil.karte, ...stil.text, display: "grid", justifyItems: "start", gap: 12 }}>
          <p>Der Bericht wird nicht gespeichert. Sichern Sie ihn als PDF, bevor Sie die Seite verlassen.</p>
          <button type="button" className="btn-primary" style={stil.knopfPrimaer} disabled={!!laedt} onClick={speicherePdf}>{laedt === "pdf" ? "PDF wird erstellt …" : "Als PDF speichern →"}</button>
          {fehler && <p role="alert" style={stil.fehlerText}>{fehler}</p>}
        </section>
      </>}
    </>
  );
}
