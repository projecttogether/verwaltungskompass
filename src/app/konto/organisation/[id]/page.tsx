import { notFound } from "next/navigation";
import { organisationsKonto } from "@/lib/konto-seite";
import { formatiereDatumZeit } from "@/lib/konto-browser";
import { MODI, SICHTBARKEIT, beitragsErgebnis } from "@/lib/organisation";
import { EBENEN, TEILE, getFrageText, type Ebene, type ScoreResult } from "@/lib/reifegrad-model";
import { gruppiereKatalog, ausblickZeilen } from "@/lib/massnahmenkatalog";
import { Seitenkopf } from "@/components/konto/seitenkopf";
import { SummaryText } from "@/components/check/symbol";
import { OrgFormular } from "@/components/konto/organisation";
import { Vorbereitung } from "@/components/konto/vorbereitung";
import { Beteiligungsuebersicht } from "@/components/konto/beteiligung";
import type { Wert } from "@/lib/anonyme-auswertung";
import { KatalogQuellen } from "@/components/katalog-quellen";
import * as stil from "@/components/konto/stil";

export const metadata = { title: "Organisation" };

function Ergebnisse({ score, ebene }: { score: ScoreResult | null; ebene?: Ebene }) {
  if (!score) return <p>Andere Fragebogenfassung · Ergebnisse nicht vergleichbar.</p>;
  return (
    <>
      <p>Gesamt {score.prozent} % · Stufe {score.stufe}</p>
      {TEILE.map(({ label, kategorie, fragen }) => {
        const k = score.kategorieScores[kategorie];
        return (
          <div key={kategorie} style={{ marginTop: ebene ? 14 : 4 }}>
            <strong>{label}</strong> · {k.beantwortet ? `${k.prozent} %` : "nicht beantwortet"}
            {ebene && k.fragen.map((f, i) => (
              <details key={f.id} style={{ marginTop: 8 }} open={f.antwort !== undefined}>
                <summary style={{ cursor: "pointer", color: stil.farben.mint }}>{f.titel} · {f.antwort === undefined ? "nicht beantwortet" : `${f.antwort}/${f.max}`}</summary>
                <p style={{ marginBlock: 6 }}>{getFrageText(fragen[i], ebene).beschreibung}</p>
                {f.option && <p><strong>Antwort</strong> · {f.option}</p>}
              </details>
            ))}
          </div>
        );
      })}
    </>
  );
}

function Durchschnitt({ werte }: { werte: Wert[] }) {
  return werte.map(({ label, wert }) => <p key={label}>{label} · {wert === null ? "zu wenige Antworten" : `${wert} %`}</p>);
}

export default async function OrganisationSeite({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ bewertung?: string }>;
}) {
  const { id } = await params;
  const { bewertung } = await searchParams;
  const pfad = `/konto/organisation/${encodeURIComponent(id)}`;
  const { dienste, mitglied } = await organisationsKonto(pfad);
  const service = dienste.organisationen;
  if (bewertung) {
    const teil = await service.freigabe(mitglied.id, id, bewertung);
    if (!teil) notFound();
    const { katalog } = teil;
    return (
      <div style={stil.seite}>
        <Seitenkopf><a href={pfad} style={stil.textLink}>← Zur Organisation</a></Seitenkopf>
        <main style={{ ...stil.inhalt, ...stil.text, margin: "0 auto", overflowWrap: "anywhere" }}>
          <h1 style={stil.titel}>{teil.email}</h1>
          <p>Freigegeben am {formatiereDatumZeit(teil.geteiltAm)} · {EBENEN[teil.stand.ebene].label}</p>
          <section style={{ ...stil.karte, marginBlock: 20 }}><Ergebnisse score={beitragsErgebnis(teil.stand)} ebene={teil.stand.ebene} /></section>
          <h2 style={stil.abschnittTitel}>Maßnahmenkatalog</h2>
          {!katalog && <p>Kein Katalog zum Zeitpunkt der Freigabe.</p>}
          {katalog && <p style={stil.klein}>{katalog.org_name} · {katalog.disclaimer}</p>}
          {katalog?.ausblick && ausblickZeilen(katalog.ausblick).map((text, i) => <p key={i}>{text}</p>)}
          {katalog && gruppiereKatalog(katalog).map(g => g.massnahmen.map((m, i) => (
            <article key={i} style={{ ...stil.karte, marginBlock: 12 }}>
              <h3><strong>{m.titel}</strong> · {m.bereich}</h3>
              <p style={stil.klein}>{g.label} · Aufwand {m.aufwand}{m.fixiert && " · fixiert"}</p>
              <p>{m.beschreibung}</p>
              {m.verantwortung === "fremd" && <p>Entscheidung durch {m.wer} · Eigener Beitrag · {m.eigener_beitrag}</p>}
              {m.quellen?.length ? <div style={{ background: "white", padding: 8, borderRadius: 6, marginTop: 10 }}><KatalogQuellen quellen={m.quellen} /></div> : null}
            </article>
          )))}
        </main>
      </div>
    );
  }
  const ansicht = await service.ansicht(mitglied.id, id);
  if (!ansicht) notFound();
  const { org, eigeneFreigaben, leitung } = ansicht;
  const vorbereitung = await service.vorbereitung(mitglied.id, id);
  const bewertungen = await dienste.bewertungen.liste(mitglied.id);
  const anonym = org.modus === "anonym";
  const auswahl = bewertungen.filter(b => eigeneFreigaben.some(f => f.id === b.id) || (b.uebersicht?.prozent != null && (!anonym || !eigeneFreigaben.length)));
  return (
    <div style={stil.seite}>
      <Seitenkopf><a href="/konto" style={stil.textLink}>← Mein Bereich</a></Seitenkopf>
      <main style={{ ...stil.inhalt, display: "grid", gap: 18, overflowWrap: "anywhere" }}>
        <header>
          <h1 style={stil.titel}>{org.name}</h1>
          <p style={stil.text}><strong>{MODI[org.modus]}</strong> · {SICHTBARKEIT[org.modus]}</p>
        </header>
        {!(anonym && org.admin) && <section style={{ ...stil.karte, display: "grid", justifyItems: "start", gap: 12 }}>
          {vorbereitung?.einheit && <p style={stil.text}>Ihre Einheit · <strong>{vorbereitung.einheit}</strong></p>}
          <p style={stil.text}>Der Check beginnt mit den Angaben Ihrer Organisation. Ihre Bewertung bleibt privat, bis Sie sie unten freigeben.</p>
          <a className="btn-primary" style={stil.knopfPrimaer} href={`/check?neu=1&organisation=${encodeURIComponent(id)}`}>Check für diese Organisation starten →</a>
        </section>}
        {leitung && <>
          <Vorbereitung id={id} modus={org.modus} kontext={leitung.kontext} einheiten={leitung.einheiten} baseURL={dienste.baseURL} jetzt={dienste.jetzt()} />
          <Beteiligungsuebersicht id={id} modus={org.modus} einheiten={leitung.einheiten} beteiligung={leitung.beteiligung} erinnertAm={leitung.erinnertAm} jetzt={dienste.jetzt()} />
          <section style={{ ...stil.karte, ...stil.text }}>
            <h2 style={stil.abschnittTitel}>{anonym ? "Durchschnitt der Organisation" : "Freigegebene Bewertungen"}</h2>
            {anonym && leitung.werte?.gesamt && <p>Pro Einheit und Bereich fließen neue Beiträge jeweils zu dritt ein. Zieht ein Mitglied seinen Beitrag zurück, zählen auch die beiden mit ihm gezählten Beiträge nicht mehr. Das erschwert Rückschlüsse auf einzelne Mitglieder.</p>}
            {anonym ? leitung.werte?.gesamt ? <>
              <Durchschnitt werte={leitung.werte.gesamt} />
              {leitung.einheiten.length > 0 && [...leitung.einheiten, { id: null, name: "Ohne Einheit" }].map(e => {
                const werte = leitung.werte?.einheiten.find(w => w.einheit === e.id)?.werte;
                return werte && <details key={e.id} className="group" style={{ borderTop: "1px solid #48538d", marginTop: 12, paddingTop: 12 }}>
                  <summary className="cursor-pointer"><strong>{e.name}</strong> · {werte[0].wert === null ? "Bereiche ansehen" : `${werte[0].wert} %`}</summary>
                  <Durchschnitt werte={werte} />
                </details>;
              })}
            </> : <p>Noch keine Auswertung verfügbar. Pro Einheit und Bereich sind mindestens drei Beiträge erforderlich.</p>
              : !leitung.freigaben.length ? <p>Noch keine Freigaben.</p> : leitung.freigaben.map(f => (
                <article key={f.id} style={{ borderTop: "1px solid #48538d", marginTop: 12, paddingTop: 12 }}>
                  <strong>{f.email}</strong>{f.einheit && ` · ${f.einheit}`} · {formatiereDatumZeit(f.geteiltAm)} · {EBENEN[f.stand.ebene].label}
                  <Ergebnisse score={beitragsErgebnis(f.stand)} />
                  <a style={stil.textLink} href={`${pfad}?bewertung=${f.id}`}>Antworten und Katalog ansehen →</a>
                </article>
              ))}
          </section>
        </>}
        {anonym && org.admin && !eigeneFreigaben.length ? <section style={stil.karte}>
          <h2 style={stil.abschnittTitel}>Meine Freigaben</h2>
          <p style={stil.text}>Als Organisationsleitung tragen Sie nicht anonym bei. Mit Ihren eigenen Antworten ließen sich Rückschlüsse auf andere ziehen.</p>
        </section> : <section style={stil.karte}>
          <h2 style={stil.abschnittTitel}>Meine Freigaben</h2>
          <p style={stil.text}>Sie teilen den aktuellen Stand. Spätere Änderungen bleiben privat. {anonym && "Pro Mitglied zählt eine Bewertung. "}Sie können Ihre Freigabe jederzeit zurückziehen.{anonym && " Zum Schutz aller zählt eine zurückgezogene Bewertung danach nicht wieder mit. Für einen neuen Beitrag starten Sie eine neue Bewertung."}</p>
          {!auswahl.length && <p style={stil.text}>Noch keine passende Bewertung. <a style={stil.textLink} href={`/check?neu=1&organisation=${encodeURIComponent(id)}`}>Check starten →</a></p>}
          {auswahl.map(b => {
            const geteilt = eigeneFreigaben.find(f => f.id === b.id);
            return (
              <div key={b.id} style={{ borderTop: "1px solid #48538d", marginTop: 14, paddingTop: 14 }}>
                <p style={stil.text}><strong>{b.uebersicht?.kommune}</strong> · {b.uebersicht?.ebeneLabel} · {formatiereDatumZeit(b.erstelltAm)}</p>
                {geteilt ? <>
                  <p style={stil.klein}>Freigegeben am {formatiereDatumZeit(geteilt.geteiltAm)}</p>
                  {!geteilt.zaehlt && <p style={stil.text}>Dieser Beitrag stammt aus der Zeit vor dem verbesserten Schutz und zählt nicht mehr mit. Ziehen Sie ihn zurück und geben Sie eine neue Bewertung frei.</p>}
                  <OrgFormular daten={{ aktion: "zurueckziehen", id, bewertung: b.id }} text="Freigabe zurückziehen" />
                </> : <details className="group">
                  <summary className="cursor-pointer" style={stil.textLink}>Freigabe prüfen · {b.uebersicht?.prozent} % <SummaryText /></summary>
                  <a style={stil.textLink} href={`/check?bewertung=${b.id}`} target="_blank" rel="noopener">Bewertung öffnen ↗</a>
                  <OrgFormular daten={{ aktion: "freigeben", id, modus: org.modus, bewertung: b.id, revision: b.revision }}
                    text={anonym ? "Anonym beitragen" : "Stand namentlich freigeben"} />
                </details>}
              </div>
            );
          })}
        </section>}
        {anonym && org.admin && <details className="group" style={stil.karte}>
          <summary className="cursor-pointer" style={stil.textLink}>Zu namentlicher Sichtbarkeit wechseln <SummaryText /></summary>
          <p style={stil.text}>Bisherige anonyme Beiträge werden nicht offengelegt, sondern gelöscht. Die Bewertungen bleiben bei den Mitgliedern. Ein Wechsel zurück ist nicht möglich.</p>
          <OrgFormular daten={{ aktion: "namentlichWerden", id }} text="Zu namentlich wechseln" />
        </details>}
        <details className="group" style={stil.karte}>
          <summary className="cursor-pointer" style={stil.textLink}>Mitgliedschaft verwalten <SummaryText /></summary>
          <OrgFormular daten={{ aktion: org.admin ? "aufloesen" : "austreten", id }} text={org.admin ? "Organisation auflösen" : "Organisation verlassen"} />
        </details>
      </main>
    </div>
  );
}
