import type { ScoreResult } from "@/lib/reifegrad-model";
import { radarDaten, SKALA } from "./radar-daten";
import styles from "./radar.module.css";

export function Radar({ score, vorher }: { score: ScoreResult; vorher?: ScoreResult }) {
  const alt = vorher && radarDaten(vorher);
  const { achsen, netz, flaeche } = radarDaten(score);
  return (
    <figure className={styles.radar} aria-label="Ergebnis nach Bereichen">
      <div aria-hidden="true">
        <svg viewBox="-136 -136 272 250">
          {netz.map((ring, i) => <polygon key={i} points={ring.join(" ")} stroke="#7e8cc5" fill="none" />)}
          {achsen.map(a => (
            <line key={a.teil} x2={a.ende[0]} y2={a.ende[1]} stroke={a.tief ? "#ffd495" : "#7e8cc5"} />
          ))}
          {flaeche && <polygon points={flaeche.join(" ")} fill="#64d2b4" fillOpacity=".3" stroke="#82e4c9" strokeWidth="3" />}
          {alt?.flaeche && <polygon points={alt.flaeche.join(" ")} fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="5 4" />}
          {achsen.map(a => (
            <g key={a.teil} color={a.tief ? "#ffd495" : "#82e4c9"} fill="currentColor">
              {!flaeche && a.punkt && <line x2={a.punkt[0]} y2={a.punkt[1]} stroke="currentColor" strokeWidth="4" />}
              {a.punkt && <circle cx={a.punkt[0]} cy={a.punkt[1]} r={a.tief ? 7 : 5} stroke="#152567" strokeWidth="2" />}
              <text x={a.buchstabe[0]} y={a.buchstabe[1]} textAnchor="middle" dy=".35em" fontSize="16" fontWeight="700"
                fill={a.wert === null ? "#bbc3e1" : undefined}>{a.teil}</text>
            </g>
          ))}
          {alt?.achsen.map(a => a.punkt && <circle key={a.teil} cx={a.punkt[0]} cy={a.punkt[1]} r="8" fill="none" stroke="white" strokeWidth="2" />)}
        </svg>
        <p>{SKALA}</p>
      </div>
      <figcaption>
        {alt && <p>○ Vorher · ● Aktuell</p>}
        <ol>
          {achsen.map((a, i) => (
            <li key={a.teil} className={a.tief ? styles.tief : undefined}>
              <b>{a.teil}</b>
              <span>{a.label}{a.tief && <small>Niedrigster Wert</small>}</span>
              <strong>{alt && a.wert !== null && `${alt.achsen[i].wert} → `}{a.wert === null ? "–" : `${a.wert} %`}</strong>
            </li>
          ))}
        </ol>
        {!flaeche && <p>– Keine Fragen beantwortet</p>}
      </figcaption>
    </figure>
  );
}
