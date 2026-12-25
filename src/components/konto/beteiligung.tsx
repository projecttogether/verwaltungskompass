import { formatiereDatum } from "@/lib/konto-browser";
import type { Beteiligung, berechneBeteiligung } from "@/lib/beteiligung";
import { ERINNERUNG_TAGE, MIN_BEITRAEGE, OHNE_EINHEIT, type Modus } from "@/lib/organisation";
import { OrgFormular } from "./organisation";
import * as stil from "./stil";

function Zeile({ name, werte, anonym, summe }: { name: string; werte: Beteiligung; anonym: boolean; summe?: boolean }) {
  // Several units below the first step can add up to more than two, so an empty total only says that.
  const zahl = (n: number) => !anonym ? n : n ? `mindestens ${n}` : summe ? "noch nicht sichtbar" : `unter ${MIN_BEITRAEGE}`;
  // Below the first step there is no lower bound worth a percentage.
  const quote = werte.quote === null || (anonym && !werte.quote) ? null : werte.quote;
  return (
    <article aria-label={name} style={{ borderTop: "1px solid #48538d", marginTop: 14, paddingTop: 14, display: "grid", gap: 8 }}>
      <p style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <strong>{name}</strong>
        {quote !== null && <span style={{ whiteSpace: "nowrap" }}>{anonym && quote < 100 && "mindestens "}{quote} %</span>}
      </p>
      {werte.eingeladen !== null && <div aria-hidden style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,0.12)" }}>
        <div style={{ height: 8, borderRadius: 4, width: `${quote ?? 0}%`, background: stil.farben.mint }} />
      </div>}
      <p style={stil.klein}>
        {werte.eingeladen !== null && `Eingeladen ${werte.eingeladen} · `}Begonnen {zahl(werte.begonnen)} · Abgeschlossen {zahl(werte.abgeschlossen)}
      </p>
    </article>
  );
}

/** Participation per unit and the reminder. Never says who is missing. */
export function Beteiligungsuebersicht({ id, modus, einheiten, beteiligung, erinnertAm, jetzt }: {
  id: string; modus: Modus; einheiten: { id: string; name: string }[]; beteiligung: ReturnType<typeof berechneBeteiligung>; erinnertAm: Date | null; jetzt: Date;
}) {
  const anonym = modus === "anonym";
  const name = (einheit: string) => einheiten.find(e => e.id === einheit)?.name ?? "";
  const wieder = erinnertAm && new Date(erinnertAm.getTime() + ERINNERUNG_TAGE * 86400_000);
  return (
    <section aria-labelledby="beteiligung" style={{ ...stil.karte, ...stil.text }}>
      <h2 id="beteiligung" style={stil.abschnittTitel}>Beteiligung</h2>
      <p>Abgeschlossen heißt freigegeben. {einheiten.length ? "Die Quote bezieht sich auf die Zahl der eingeladenen Personen, die Sie bei der Einheit eintragen." : "Für eine Quote legen Sie oben Einheiten mit der Zahl der eingeladenen Personen an."}
        {anonym && " Zum Schutz der Mitglieder sehen Sie nur Dreierschritte und nicht, wer teilgenommen hat. Erreichte Schritte bleiben stehen, auch wenn jemand die Organisation verlässt oder eine Freigabe zurückzieht."}</p>
      {einheiten.length > 0 && <Zeile summe name="Insgesamt" werte={beteiligung.gesamt} anonym={anonym} />}
      {beteiligung.einheiten.map(z => <Zeile key={z.einheit} anonym={anonym} werte={z}
        name={z.einheit ? name(z.einheit) : einheiten.length ? OHNE_EINHEIT : "Alle Mitglieder"} />)}
      {(beteiligung.verdeckt.length > 0 || (!einheiten.length && !beteiligung.einheiten.length)) && <p style={{ borderTop: "1px solid #48538d", marginTop: 14, paddingTop: 14 }}>
        Weniger als {MIN_BEITRAEGE} Mitglieder haben begonnen{beteiligung.verdeckt.length > 0 && `: ${beteiligung.verdeckt.map(name).join(", ")}`}.
      </p>}
      <div style={{ borderTop: "1px solid #48538d", marginTop: 14, paddingTop: 14 }}>
        <p>Eine Erinnerung per E-Mail erhalten alle Mitglieder ohne Freigabe und alle mit offener persönlicher Einladung. Sie erfahren nicht, an wen sie geht.</p>
        {erinnertAm && <p style={{ ...stil.klein, marginTop: 8 }}>Zuletzt erinnert am {formatiereDatum(erinnertAm)}{wieder && wieder > jetzt && ` · wieder möglich ab ${formatiereDatum(wieder)}`}</p>}
        {!(wieder && wieder > jetzt) && <OrgFormular daten={{ aktion: "erinnern", id }} text="Erinnerung senden" />}
      </div>
    </section>
  );
}
