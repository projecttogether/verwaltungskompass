"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { kontoBrowser } from "@/lib/konto-browser";
import { MODI, SICHTBARKEIT, orgAktion, type Einheit, type OrgAktion, type OrgKontext, type Organisation } from "@/lib/organisation";
import { KommuneInput } from "@/components/check/kommune-input";
import { SummaryText } from "@/components/check/symbol";
import * as stil from "./stil";

// Fields the member fills in come from the form itself.
type Aktion = Exclude<OrgAktion, { aktion: "erstellen" | "einladen" | "vorbereiten" | "einheitAnlegen" | "einheitAendern" }>
  | { aktion: "erstellen" } | { aktion: "einladen" | "vorbereiten" | "einheitAnlegen"; id: string } | { aktion: "einheitAendern"; id: string; einheit: string };

const optionStil = { background: stil.farben.blau };

export function OrgFormular({ daten, text, einheiten = [], einheit, kontext }: {
  daten: Aktion; text: string; einheiten?: Einheit[]; einheit?: Einheit; kontext?: OrgKontext | null;
}) {
  const router = useRouter();
  const [fehler, setFehler] = useState("");
  const [wartet, setWartet] = useState(false);
  const [gesendet, setGesendet] = useState("");
  const [kommune, setKommune] = useState(kontext?.kommune ?? "");
  const ende = daten.aktion === "aufloesen" || daten.aktion === "austreten";

  async function absenden(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formular = event.currentTarget;
    const parsed = orgAktion.safeParse({ ...daten, ...Object.fromEntries(new FormData(formular)) });
    if (!parsed.success) {
      setFehler("Bitte prüfen Sie Ihre Angaben.");
      return;
    }
    const aktion = parsed.data;
    setFehler("");
    setGesendet("");
    setWartet(true);
    try {
      const id = await kontoBrowser.organisation(aktion);
      if (aktion.aktion === "einladen") {
        formular.reset();
        setGesendet("Einladung gesendet.");
      } else if (ende) router.push("/konto");
      else if (aktion.aktion === "erstellen" || aktion.aktion === "beitreten") router.push(`/konto/organisation/${id}`);
      else {
        if (aktion.aktion === "vorbereiten" || aktion.aktion === "einheitAendern") setGesendet("Gespeichert.");
        if (aktion.aktion === "erinnern") setGesendet("Die Erinnerungen werden jetzt versendet.");
        if (aktion.aktion === "einheitAnlegen") formular.reset();
        router.refresh();
      }
    } catch (e) {
      setFehler(e instanceof Error ? e.message : "Bitte versuchen Sie es erneut.");
    }
    setWartet(false);
  }

  return (
    <form onSubmit={absenden} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "start", gap: 12, marginTop: 12 }}>
      {daten.aktion === "erstellen" && <>
        <label style={{ ...stil.label, width: "100%" }}>Name der Organisation
          <input required name="name" maxLength={100} style={stil.eingabe} />
        </label>
        <fieldset>
          <legend style={stil.label}>Sichtbarkeit wählen</legend>
          {(["anonym", "namentlich"] as const).map(modus => (
            <label key={modus} style={{ ...stil.text, display: "block", marginBottom: 8 }}>
              <input type="radio" name="modus" value={modus} required /> <strong>{MODI[modus]}</strong> · {SICHTBARKEIT[modus]}
            </label>
          ))}
          <p style={stil.klein}>Später können Sie nur von anonym zu namentlich wechseln. Alle anonymen Beiträge werden dabei gelöscht.</p>
        </fieldset>
      </>}
      {daten.aktion === "einladen" && <>
        <label style={{ ...stil.label, width: "100%" }}>E-Mail-Adresse des Mitglieds
          <input type="email" name="email" maxLength={254} required style={stil.eingabe} />
        </label>
        {einheiten.length > 0 && <label style={{ ...stil.label, width: "100%" }}>Einheit
          <select name="einheit" style={stil.eingabe}>
            <option value="" style={optionStil}>Ohne Einheit</option>
            {einheiten.map(e => <option key={e.id} value={e.id} style={optionStil}>{e.name}</option>)}
          </select>
        </label>}
        <p style={stil.klein}>Der persönliche Link gilt einmalig für sieben Tage. Eine neue Einladung ersetzt die bisherige.</p>
      </>}
      {(daten.aktion === "einheitAnlegen" || daten.aktion === "einheitAendern") && <>
        <label style={{ ...stil.label, width: "100%" }}>Name der Einheit
          <input required name="name" maxLength={100} defaultValue={einheit?.name} placeholder="z. B. Bürgeramt" style={stil.eingabe} />
        </label>
        <label style={{ ...stil.label, width: "100%" }}>Zahl der eingeladenen Personen
          <input required type="number" name="personen" min={1} max={100000} defaultValue={einheit?.personen} style={stil.eingabe} />
        </label>
      </>}
      {daten.aktion === "vorbereiten" && <>
        <div style={{ width: "100%" }}>
          <label htmlFor="org-kommune" style={stil.label}>Kommune</label>
          <KommuneInput id="org-kommune" value={kommune} onChange={setKommune} />
          <input type="hidden" name="kommune" value={kommune} />
        </div>
        <label style={{ ...stil.label, width: "100%" }}>Größe der Verwaltung
          <input name="groesse" maxLength={200} defaultValue={kontext?.groesse} placeholder="z. B. 180 Beschäftigte" style={stil.eingabe} />
        </label>
        <label style={{ ...stil.label, width: "100%" }}>Struktur
          <textarea name="struktur" rows={3} maxLength={1500} defaultValue={kontext?.struktur} placeholder="z. B. drei Fachbereiche mit acht Ämtern" style={stil.eingabe} />
        </label>
        <label style={{ ...stil.label, width: "100%" }}>Laufende Vorhaben
          <textarea name="vorhaben" rows={3} maxLength={1500} defaultValue={kontext?.vorhaben} placeholder="z. B. Einführung der E-Akte, Terminbuchung online" style={stil.eingabe} />
        </label>
        <p style={stil.klein}>Mitglieder sehen diese Angaben vor dem Start und müssen sie nicht erneut eingeben. Nutzen sie die KI-Beratung, gehen die Angaben an den gewählten KI-Anbieter. Bitte keine Namen von Personen eintragen.</p>
      </>}
      {daten.aktion === "freigeben" && <label style={stil.text}>
        <input type="checkbox" required /> {daten.modus === "anonym" ? "Meine Antworten dürfen in den Durchschnitt einfließen." :
          "Ich teile meine E-Mail-Adresse, Antworten, Ergebnisse und den aktuellen Katalog mit der Organisationsleitung."}
      </label>}
      {daten.aktion === "namentlichWerden" && <label style={stil.text}>
        <input type="checkbox" required /> Alle anonymen Beiträge und Durchschnittswerte endgültig löschen. Ab jetzt geben Mitglieder nur noch namentlich frei.
      </label>}
      {ende && <label style={stil.text}>
        <input type="checkbox" required /> {daten.aktion === "aufloesen" ? "Organisation, Einladungen und alle Freigaben endgültig löschen." : "Organisation verlassen und meine Freigaben beenden."} Persönliche Bewertungen bleiben erhalten.
      </label>}
      <button type="submit" className="btn-ghost" disabled={wartet} style={ende || daten.aktion === "namentlichWerden" || daten.aktion === "einheitLoeschen" ? stil.knopfGefahr : stil.knopfRahmen}>{text} →</button>
      {gesendet && <p role="status" style={stil.text}>{gesendet}</p>}
      {fehler && <p role="alert" style={stil.fehlerText}>{fehler}</p>}
    </form>
  );
}

/** A link to copy, for example into a circular mail. */
export function LinkFeld({ url, label }: { url: string; label: string }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <input readOnly aria-label={label} value={url} onFocus={e => e.target.select()} style={{ ...stil.eingabe, flex: "1 1 220px", width: "auto", minWidth: 0 }} />
      <button type="button" className="btn-ghost" style={stil.knopfRahmen}
        onClick={() => void navigator.clipboard.writeText(url).then(() => setKopiert(true), () => {})}>Link kopieren</button>
      {kopiert && <span role="status" style={stil.klein}>Kopiert.</span>}
    </div>
  );
}

export function Organisationen({ liste }: { liste: Organisation[] }) {
  return (
    <section aria-labelledby="organisationen" style={{ marginBottom: 40 }}>
      <h2 id="organisationen" style={stil.abschnittTitel}>Organisationen</h2>
      <div style={{ ...stil.karte, display: "grid", gap: 14, overflowWrap: "anywhere" }}>
        <p style={stil.text}>Ihre Bewertungen bleiben privat, bis Sie eine davon ausdrücklich freigeben. Zum Beitreten öffnen Sie den Einladungslink aus Ihrer E-Mail.</p>
        {liste.map(org => (
          <a style={stil.textLink} key={org.id} href={`/konto/organisation/${org.id}`}>
            <strong>{org.name}</strong> · {MODI[org.modus]} · {org.admin ? "Organisation verwalten" : "Freigaben verwalten"} →
          </a>
        ))}
        <details className="group">
          <summary className="cursor-pointer" style={stil.textLink}>Organisation gründen und leiten <SummaryText /></summary>
          <OrgFormular daten={{ aktion: "erstellen" }} text="Organisation erstellen" />
        </details>
      </div>
    </section>
  );
}
