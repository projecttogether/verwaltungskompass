import { redirect } from "next/navigation";
import { organisationsKonto, seitenKonto } from "@/lib/konto-seite";
import { MODI, SICHTBARKEIT } from "@/lib/organisation";
import { Seitenkopf } from "@/components/konto/seitenkopf";
import { OrgFormular } from "@/components/konto/organisation";
import * as stil from "@/components/konto/stil";

export const metadata = { title: "Einladung", referrer: "no-referrer" };

export default async function Einladung({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pfad = `/konto/einladung/${encodeURIComponent(id)}`;
  const konto = await seitenKonto();
  // A unit's link shows the visibility mode before anyone enters an email address.
  const offen = konto.dienste && !konto.mitglied ? await konto.dienste.organisationen.einladung(null, id) : undefined;
  if (!offen && !konto.mitglied) redirect(`/anmelden?weiter=${encodeURIComponent(pfad)}`);
  const angemeldet = offen ? null : await organisationsKonto(pfad);
  const org = offen ?? await angemeldet!.dienste.organisationen.einladung(angemeldet!.mitglied.email, id);
  return (
    <div style={stil.seite}>
      <Seitenkopf>{angemeldet && <a style={stil.textLink} href="/konto">← Mein Bereich</a>}</Seitenkopf>
      <main style={{ ...stil.inhalt, display: "grid", justifyItems: "start", gap: 14, overflowWrap: "anywhere" }}>
        <h1 style={stil.titel}>Einladung{org && ` · ${org.name}`}</h1>
        {org ? <>
          {org.einheit && <p style={stil.text}>Ihre Einheit · <strong>{org.einheit}</strong></p>}
          <p style={stil.text}><strong>{MODI[org.modus]}</strong> · {SICHTBARKEIT[org.modus]}</p>
          {angemeldet ? <>
            <p style={stil.text}>Der Beitritt als {angemeldet.mitglied.email} gibt keine Bewertungen frei. Das entscheiden Sie später für jede Bewertung selbst.</p>
            <OrgFormular daten={{ aktion: "beitreten", einladung: id, modus: org.modus }} text="Organisation beitreten" />
          </> : <>
            <p style={stil.text}>Zum Beitreten melden Sie sich mit Ihrer E-Mail-Adresse an. Sie erhalten einen Code, ein Passwort brauchen Sie nicht. Bewertungen geben Sie erst später und nur ausdrücklich frei.</p>
            <a className="btn-primary" style={stil.knopfPrimaer} href={`/anmelden?weiter=${encodeURIComponent(pfad)}`}>Anmelden und fortfahren →</a>
          </>}
        </> : <p style={stil.text}>Der Link ist abgelaufen, wurde bereits verwendet oder gehört zu einer anderen E-Mail-Adresse. Prüfen Sie Ihre Anmeldung oder bitten Sie um eine neue Einladung.</p>}
      </main>
    </div>
  );
}
