import { useState } from "react";
import type { MaterialAuftrag } from "@/lib/beratung";
import { zeitplan, type Katalog, type Massnahme } from "@/lib/massnahmenkatalog";
import { schaetzung, type Material, type Vorlage } from "@/lib/umsetzung";
import { SummaryText } from "./symbol";
import stil from "./umsetzung.module.css";

export function Zeitplan({ katalog, oeffnen }: { katalog: Katalog; oeffnen: (i: number) => void }) {
  return (
    <section className={stil.zeitplan} aria-label="Zeitplan">
      <h3>Vorgeschlagene Reihenfolge</h3>
      <p>Erste Meilensteine nach Aufwand und Zuständigkeit. Wählen Sie eine Maßnahme für die nächsten Schritte.</p>
      {zeitplan(katalog).map(({ zeit, massnahmen }) => (
        <div key={zeit}>
          <strong>{zeit}</strong>
          <ul>{massnahmen.map((m, i) => (
            <li key={i}><button type="button" onClick={() => oeffnen(katalog.massnahmen.indexOf(m))}>→ {m.titel}</button></li>
          ))}</ul>
        </div>
      ))}
    </section>
  );
}

function Entwurf({ vorlage }: { vorlage: Vorlage }) {
  const [fehler, setFehler] = useState(false);
  async function herunterladen(format: "docx" | "xlsx") {
    setFehler(false);
    try {
      const { vorlageDatei } = await import("@/lib/vorlage-export");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(vorlageDatei(vorlage, format));
      link.download = `Entwurf-${vorlage.titel.replace(/[^\p{L}\p{N}]+/gu, "-")}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
    } catch { setFehler(true); }
  }
  return (
    <section>
      <h4>Entwurf · {vorlage.titel}</h4>
      <p>{vorlage.anleitung}</p>
      <div className={stil.tabelle} tabIndex={0} role="region" aria-label="Vorschau der Vorlage">
        <table>
          <thead><tr>{vorlage.spalten.map((s, i) => <th key={i} scope="col">{s}</th>)}</tr></thead>
          <tbody>{vorlage.zeilen.map((z, i) => <tr key={i}>{z.map((s, j) => <td key={j}>{s}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p>Bitte prüfen und anpassen. Bearbeitbar herunterladen</p>
      <button type="button" onClick={() => herunterladen("docx")}>↓ Word (.docx)</button>
      <button type="button" onClick={() => herunterladen("xlsx")}>↓ Excel (.xlsx)</button>
      {fehler && <p role="alert">Download fehlgeschlagen. Bitte erneut versuchen.</p>}
    </section>
  );
}

export function MaterialArchiv({ material }: { material: Material[] }) {
  if (!material.length) return null;
  return (
    <section className="my-4 w-full rounded-lg bg-slate-100 p-3 text-left text-xs text-[#00125A]">
      <h3 className="font-semibold">Arbeitsmaterial aus früheren Katalogen</h3>
      {material.map((eintrag, i) => (
        <details key={i} className="group mt-2">
          <summary className="cursor-pointer">{eintrag.massnahme.titel} <SummaryText /></summary>
          <p>{eintrag.massnahme.beschreibung}</p>
          <Arbeitsmaterial eintrag={eintrag} auftrag={null} />
        </details>
      ))}
    </section>
  );
}

export interface MaterialProps {
  material: Material[];
  auftrag: MaterialAuftrag | null;
  erstellen?: (auftrag: MaterialAuftrag) => void;
  materialFehler: string | null;
}

export function Arbeitsmaterial({ eintrag, massnahme, erstellen, auftrag }: {
  eintrag?: Material; massnahme?: Massnahme;
} & Pick<MaterialProps, "erstellen" | "auftrag">) {
  const plan = eintrag?.plan;
  const vorlage = eintrag?.vorlage;
  if (!eintrag && !erstellen) return null;
  return (
    <div className={stil.material}>
      {plan ? (
        <section>
          <h4>Umsetzungsplan{eintrag.teamgroesse && ` · ${eintrag.teamgroesse} ${eintrag.teamgroesse === 1 ? "Person" : "Personen"}`}</h4>
          <ol>{plan.schritte.map((schritt, i) => (
            <li key={i}><strong>{schritt.wann} · {schritt.wer}</strong><br />{schritt.aufgabe}</li>
          ))}</ol>
          <h4>Aufwand und Nutzen · KI-Schätzung</h4>
          <dl>{schaetzung(plan).map(([titel, wert]) => <div key={titel}><dt>{titel}</dt><dd>{wert}</dd></div>)}</dl>
        </section>
      ) : erstellen && massnahme && (
        <form onSubmit={e => {
          e.preventDefault();
          const team = new FormData(e.currentTarget).get("team");
          erstellen({ massnahme, art: "plan", teamgroesse: team ? Number(team) : undefined });
        }}>
          <h4>Umsetzung planen</h4>
          <p>Die KI berücksichtigt Ihre Rolle, das Gespräch und die verfügbare Teamgröße.</p>
          <label>Teamgröße (optional) <input name="team" type="number" min="1" max="999999" step="1" placeholder="z. B. 5" /></label>
          <button type="submit" disabled={!!auftrag}>+ Plan und Schätzung erstellen</button>
        </form>
      )}
      {vorlage ? <Entwurf vorlage={vorlage} /> : erstellen && massnahme && (
        <section>
          <h4>Arbeitsvorlage</h4>
          <p>Die KI erstellt aus Titel und Themenbereich einen allgemeinen Entwurf für Word und Excel.</p>
          <button type="button" disabled={!!auftrag} onClick={() => erstellen({ massnahme, art: "vorlage" })}>+ Vorlage erstellen</button>
        </section>
      )}
    </div>
  );
}
