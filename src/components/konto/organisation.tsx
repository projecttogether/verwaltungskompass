"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { kontoBrowser } from "@/lib/konto-browser";
import { MODI, SICHTBARKEIT, orgAktion, type OrgAktion, type Organisation } from "@/lib/organisation";
import { SummaryText } from "@/components/check/symbol";
import * as stil from "./stil";

type Aktion = Exclude<OrgAktion, { aktion: "erstellen" | "einladen" }> | { aktion: "erstellen" } | { aktion: "einladen"; id: string };

export function OrgFormular({ daten, text }: { daten: Aktion; text: string }) {
  const router = useRouter();
  const [fehler, setFehler] = useState("");
  const [wartet, setWartet] = useState(false);
  const [gesendet, setGesendet] = useState(false);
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
    setGesendet(false);
    setWartet(true);
    try {
      const id = await kontoBrowser.organisation(aktion);
      if (aktion.aktion === "einladen") {
        formular.reset();
        setGesendet(true);
      } else if (ende) router.push("/konto");
      else if (aktion.aktion === "erstellen" || aktion.aktion === "beitreten") router.push(`/konto/organisation/${id}`);
      else router.refresh();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : "Bitte versuchen Sie es erneut.");
    }
    setWartet(false);
  }

  return (
    <form onSubmit={absenden} style={{ display: "grid", justifyItems: "start", gap: 12, marginTop: 12 }}>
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
        <p style={stil.klein}>Der persönliche Link gilt einmalig für sieben Tage. Eine neue Einladung ersetzt die bisherige.</p>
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
      <button type="submit" className="btn-ghost" disabled={wartet} style={ende || daten.aktion === "namentlichWerden" ? stil.knopfGefahr : stil.knopfRahmen}>{text} →</button>
      {gesendet && <p role="status" style={stil.text}>Einladung gesendet.</p>}
      {fehler && <p role="alert" style={stil.fehlerText}>{fehler}</p>}
    </form>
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
