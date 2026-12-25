import { SummaryText } from "@/components/check/symbol";
import { formatiereDatum } from "@/lib/konto-browser";
import { MIN_BEITRAEGE, type Einheit, type Modus, type OrgKontext } from "@/lib/organisation";
import { LinkFeld, OrgFormular } from "./organisation";
import * as stil from "./stil";

/** Everything an admin sets up before the invitations go out. */
export function Vorbereitung({ id, modus, kontext, einheiten, baseURL, jetzt }: {
  id: string; modus: Modus; kontext: OrgKontext | null; einheiten: Einheit[]; baseURL: string; jetzt: Date;
}) {
  return (
    <section style={{ ...stil.karte, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
      <h2 style={{ ...stil.abschnittTitel, margin: 0 }}>Rollout vorbereiten</h2>
      <details className="group">
        <summary className="cursor-pointer" style={stil.textLink}>Angaben zur Kommune {kontext ? "bearbeiten" : "vorab eintragen"} <SummaryText /></summary>
        <OrgFormular daten={{ aktion: "vorbereiten", id }} text="Angaben speichern" kontext={kontext} />
      </details>
      <h3 style={stil.label}>Einheiten und Einladungslinks</h3>
      <p style={stil.text}>Jede Einheit bekommt einen eigenen Link, den Sie zum Beispiel per Rundmail verschicken. Alle mit dem Link können beitreten. {modus === "anonym"
        && `Einheiten mit weniger als ${MIN_BEITRAEGE} Beiträgen erscheinen nicht und zählen auch nicht zum Gesamtwert. Fassen Sie kleine Einheiten deshalb zusammen.`}</p>
      {einheiten.map(e => {
        const offen = e.link && e.linkBis && e.linkBis > jetzt;
        return (
          <article key={e.id} aria-label={e.name} style={{ borderTop: "1px solid #48538d", paddingTop: 14, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
            <p style={stil.text}><strong>{e.name}</strong> · {e.personen} {e.personen === 1 ? "Person" : "Personen"} eingeladen</p>
            {offen && <>
              <LinkFeld url={new URL(`/konto/einladung/${e.link}`, baseURL).href} label={`Einladungslink für ${e.name}`} />
              <p style={stil.klein}>Gültig bis {formatiereDatum(e.linkBis!)}</p>
            </>}
            {!offen && <OrgFormular daten={{ aktion: "linkErneuern", id, einheit: e.id }} text="Einladungslink erstellen" />}
            <details className="group">
              <summary className="cursor-pointer" style={stil.textLink}>Einheit bearbeiten <SummaryText /></summary>
              <OrgFormular daten={{ aktion: "einheitAendern", id, einheit: e.id }} text="Änderungen speichern" einheit={e} />
              {offen && <>
                <OrgFormular daten={{ aktion: "linkErneuern", id, einheit: e.id }} text="Link ersetzen, der bisherige wird ungültig" />
                <OrgFormular daten={{ aktion: "linkSperren", id, einheit: e.id }} text="Link sperren" />
              </>}
              <OrgFormular daten={{ aktion: "einheitLoeschen", id, einheit: e.id }} text={modus === "anonym" ? "Einheit entfernen, gezählte Beiträge bleiben im Gesamtwert" : "Einheit löschen, Mitglieder und Freigaben bleiben ohne Einheit"} />
            </details>
          </article>
        );
      })}
      <details className="group" open={!einheiten.length}>
        <summary className="cursor-pointer" style={stil.textLink}>Einheit hinzufügen <SummaryText /></summary>
        <OrgFormular daten={{ aktion: "einheitAnlegen", id }} text="Einheit hinzufügen" />
      </details>
      <details className="group">
        <summary className="cursor-pointer" style={stil.textLink}>Mitglied per E-Mail einladen <SummaryText /></summary>
        <OrgFormular daten={{ aktion: "einladen", id }} text="Einladung senden" einheiten={einheiten} />
      </details>
    </section>
  );
}
