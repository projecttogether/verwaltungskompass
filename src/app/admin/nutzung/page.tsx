import type { Metadata } from "next";
import { AdminRahmen } from "@/components/konto/admin-teile";
import * as stil from "@/components/konto/stil";
import { formatiereDatum } from "@/lib/konto-browser";
import { adminSeite } from "@/lib/konto-seite";
import { KENNZAHLEN, leseNutzung, type Nutzungszeile } from "@/lib/nutzungsstatistik";
import css from "./nutzung.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nutzungsstatistik" };

function anteil(teil: number, gesamt: number) {
  return gesamt ? (teil / gesamt).toLocaleString("de-DE", { style: "percent", maximumFractionDigits: 1 }) : "–";
}

function Zaehler({ titel, zeilen }: { titel: string; zeilen: Nutzungszeile[] }) {
  const max = Math.max(1, ...zeilen.map((z) => z.gesamt));
  return (
    <table className={css.tabelle}>
      <thead>
        <tr><th scope="col">{titel}</th><th scope="col">Anonym</th><th scope="col">Mit Konto</th><th scope="col">Gesamt</th></tr>
      </thead>
      <tbody>
        {zeilen.map((z) => (
          <tr key={z.name}>
            <th scope="row">
              {z.name}
              <span className={css.balken} aria-hidden="true">
                <span style={{ width: `${100 * z.anonym / max}%`, background: stil.farben.mint }} />
                <span style={{ width: `${100 * z.angemeldet / max}%`, background: stil.farben.lila }} />
              </span>
            </th>
            <td>{z.anonym}</td><td>{z.angemeldet}</td><td>{z.gesamt}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function NutzungSeite({ searchParams }: { searchParams: Promise<{ kennzahl?: string }> }) {
  const { dienste, mitglied } = await adminSeite("/admin/nutzung");
  const { kennzahl } = await searchParams;
  const daten = await leseNutzung(dienste.db, dienste.jetzt(), kennzahl);
  const { aufrufe, starts, auswertungen, verlauf } = daten;
  return (
    <AdminRahmen email={mitglied.email} zurueck={{ href: "/admin", text: "Verwaltung" }}>
      <h1 style={stil.titel}>Nutzungsstatistik</h1>
      <p style={stil.text}>{formatiereDatum(verlauf[0].name)} bis heute · 14 Kalendertage · Berliner Zeit</p>
      <dl className={css.kennzahlen}>
        {[
          ["Seitenaufrufe", aufrufe.gesamt],
          ["Davon mit Konto", anteil(aufrufe.angemeldet, aufrufe.gesamt)],
          ["Checks begonnen", starts],
          ["Abschlussquote", anteil(auswertungen, starts)],
        ].map(([label, wert]) => (
          <div key={label} style={stil.karte}><dt style={stil.klein}>{label}</dt><dd>{wert}</dd></div>
        ))}
      </dl>
      <p style={stil.text}>
        Gezählt werden Aktionen. Die Abschlussquote setzt Auswertungen ins Verhältnis zu begonnenen Checks.
        Wiederholungen und später fortgesetzte Checks können zu Werten über 100 % führen.
        Einzelne Fragen lassen sich überspringen.
      </p>
      <div className={css.spalten}>
        <section>
          <h2 style={stil.abschnittTitel}>Schritte im Check und Anmeldung</h2>
          <Zaehler titel="Aktion" zeilen={daten.schritte} />
          <h2 style={stil.abschnittTitel}>Zeit bis zur Auswertung</h2>
          <Zaehler titel="Dauer" zeilen={daten.dauer} />
          <p style={stil.klein}>Nach einem Neuladen oder bei erneuter Auswertung fehlt die Startzeit.</p>
        </section>
        <section id="verlauf">
          <h2 style={stil.abschnittTitel}>Tagesverlauf</h2>
          <form method="get" action="/admin/nutzung#verlauf" className={css.auswahl}>
            <select aria-label="Kennzahl im Tagesverlauf" name="kennzahl" defaultValue={daten.kennzahl} style={{ ...stil.eingabe, background: stil.farben.blau }}>
              {Object.entries(KENNZAHLEN).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <button type="submit" className="btn-primary" style={stil.knopfPrimaer}>Anzeigen</button>
          </form>
          <Zaehler titel="Tag" zeilen={verlauf.map((z) => ({ ...z, name: formatiereDatum(z.name) }))} />
          <h2 style={stil.abschnittTitel}>Seitenaufrufe</h2>
          <Zaehler titel="Seite" zeilen={daten.seiten} />
        </section>
      </div>
    </AdminRahmen>
  );
}
