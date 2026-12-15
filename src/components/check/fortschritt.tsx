import type { frageFortschritt } from "@/lib/reifegrad-model";
import styles from "./fortschritt.module.css";

export function Fortschritt({ stand, aktuell }: { stand: ReturnType<typeof frageFortschritt>; aktuell: string }) {
  return (
    <aside className={styles.panel} aria-label="Ihr Fortschritt">
      <h2>Ihr Fortschritt</h2>
      <div className={styles.summen} role="status" aria-atomic="true">
        <span><b>{stand.beantwortet}</b> beantwortet</span>
        <span><b>{stand.uebersprungen}</b> übersprungen</span>
        <span><b>{stand.offen}</b> offen</span>
      </div>
      <ol>
        {stand.teile.map(({ teil, label, fragen, beantwortet }) => (
          <li key={teil} aria-label={`${teil} ${label}, ${beantwortet} von ${fragen.length} beantwortet, ${fragen.filter(f => f.status === "uebersprungen").length} übersprungen`}
            aria-current={fragen.some(f => f.id === aktuell) ? "step" : undefined}>
            <b>{teil}</b>
            <span>{label}</span>
            <span className={styles.anzahl}>{beantwortet} / {fragen.length}</span>
            <span className={styles.segmente} aria-hidden="true">
              {fragen.map(f => <i key={f.id} className={styles[f.status]} data-aktuell={f.id === aktuell} />)}
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
