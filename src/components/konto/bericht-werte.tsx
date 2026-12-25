import type { Bericht, BerichtTeil } from "@/lib/bericht";
import { formatiereDatumZeit } from "@/lib/konto-browser";
import { FRAGEBOGEN_VERSION } from "@/lib/reifegrad-model";
import * as stil from "./stil";

const prozent = (wert: number | null) => wert === null ? "zu wenige Antworten" : `${wert} %`;

export const fehlendText = (n: number) => n === 1 ? "1 ausgewählte Bewertung ist nicht mehr freigegeben und fehlt hier." : `${n} ausgewählte Bewertungen sind nicht mehr freigegeben und fehlen hier.`;

function Teil({ teil, anonym }: { teil: BerichtTeil; anonym: boolean }) {
  return (
    <article aria-label={teil.name} style={{ borderTop: "1px solid #48538d", marginTop: 14, paddingTop: 14, display: "grid", gap: 8 }}>
      <p><strong>{teil.name}</strong> · {anonym && "mindestens "}{teil.anzahl} {teil.anzahl === 1 ? "Bewertung" : "Bewertungen"}</p>
      {teil.werte.map(({ label, wert }) => (
        <div key={label}>
          <p style={{ display: "flex", justifyContent: "space-between", gap: 12, fontWeight: label === "Gesamt" ? 600 : 400 }}><span>{label}</span><span style={{ whiteSpace: "nowrap" }}>{prozent(wert)}</span></p>
          <div aria-hidden style={{ height: 6, borderRadius: 3, background: "rgba(255,255,255,0.12)" }}>
            <div style={{ height: 6, borderRadius: 3, width: `${wert ?? 0}%`, background: stil.farben.mint }} />
          </div>
        </div>
      ))}
    </article>
  );
}

/** The computed part of a combined report. */
export function BerichtWerte({ bericht }: { bericht: Bericht }) {
  const anonym = bericht.modus === "anonym";
  return (
    <section aria-labelledby="werte" style={{ ...stil.karte, ...stil.text }}>
      <h2 id="werte" style={stil.abschnittTitel}>Durchschnittswerte</h2>
      <p>Berechnet aus den Antworten, ohne KI. Übersprungene Fragen zählen nicht.</p>
      {bericht.fehlend > 0 && <p role="status">{fehlendText(bericht.fehlend)}</p>}
      <Teil teil={bericht.gesamt} anonym={anonym} />
      {bericht.einheiten.map(e => <Teil key={e.name} teil={e} anonym={anonym} />)}
      <h3 style={{ ...stil.label, marginTop: 20 }}>Enthaltene Bewertungen</h3>
      <p>{bericht.versionen.map(v => `Fragebogen Version ${v.version}: ${anonym ? "mindestens " : ""}${v.anzahl}`).join(" · ")}</p>
      {anonym ? <p>In anonymen Organisationen werden die Bewertungen nicht einzeln aufgeführt.</p> : bericht.bewertungen.map(b => (
        <p key={b.id} style={{ borderTop: "1px solid #48538d", marginTop: 8, paddingTop: 8 }}>
          {b.email} · {b.einheit} · {formatiereDatumZeit(b.geteiltAm)} · {b.ebene} · Version {b.version} · {b.werte ? `Gesamt ${prozent(b.werte[0].wert)}` : `nicht vergleichbar mit Version ${FRAGEBOGEN_VERSION}, zählt nicht mit`}
        </p>
      ))}
    </section>
  );
}
