import { organisationsKonto } from "@/lib/konto-seite";
import { MODI, SICHTBARKEIT } from "@/lib/organisation";
import { Seitenkopf } from "@/components/konto/seitenkopf";
import { OrgFormular } from "@/components/konto/organisation";
import * as stil from "@/components/konto/stil";

export const metadata = { title: "Einladung" };

export default async function Einladung({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { dienste, mitglied } = await organisationsKonto(`/konto/einladung/${encodeURIComponent(id)}`);
  const org = await dienste.organisationen.einladung(mitglied.email, id);
  return (
    <div style={stil.seite}>
      <Seitenkopf><a style={stil.textLink} href="/konto">← Mein Bereich</a></Seitenkopf>
      <main style={{ ...stil.inhalt, overflowWrap: "anywhere" }}>
        <h1 style={stil.titel}>Einladung{org && ` · ${org.name}`}</h1>
        {org ? <>
          <p style={stil.text}><strong>{MODI[org.modus]}</strong> · {SICHTBARKEIT[org.modus]}</p>
          <p style={stil.text}>Der Beitritt als {mitglied.email} gibt keine Bewertungen frei. Das entscheiden Sie später für jede Bewertung selbst.</p>
          <OrgFormular daten={{ aktion: "beitreten", einladung: id, modus: org.modus }} text="Organisation beitreten" />
        </> : <p style={stil.text}>Der Link ist abgelaufen, wurde bereits verwendet oder gehört zu einer anderen E-Mail-Adresse. Prüfen Sie Ihre Anmeldung oder bitten Sie um eine neue Einladung.</p>}
      </main>
    </div>
  );
}
