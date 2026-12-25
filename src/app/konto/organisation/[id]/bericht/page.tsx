import { notFound } from "next/navigation";
import { Bericht } from "@/components/konto/bericht";
import { Seitenkopf } from "@/components/konto/seitenkopf";
import * as stil from "@/components/konto/stil";
import { getAiCapabilities } from "@/lib/ai-config";
import { organisationsKonto } from "@/lib/konto-seite";
import { EBENEN } from "@/lib/reifegrad-model";

export const metadata = { title: "Gemeinsamer Bericht" };

export default async function BerichtSeite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pfad = `/konto/organisation/${encodeURIComponent(id)}`;
  const { dienste, mitglied } = await organisationsKonto(`${pfad}/bericht`);
  const ansicht = await dienste.organisationen.ansicht(mitglied.id, id);
  if (!ansicht?.leitung) notFound();
  const { org, leitung } = ansicht;
  // Anonymous mode offers only units that already show averages. Scores and answers stay on the server.
  const einheiten = leitung.namen.filter(n => leitung.werte?.einheiten.some(e => e.einheit === n.id));
  const freigaben = leitung.freigaben.map(f => ({ id: f.id, email: f.email, einheit: leitung.namen.find(n => n.id === f.einheit)!.name, geteiltAm: f.geteiltAm.toISOString(), ebene: EBENEN[f.stand.ebene].label }));
  return (
    <div style={stil.seite}>
      <Seitenkopf><a href={pfad} style={stil.textLink}>← Zur Organisation</a></Seitenkopf>
      <main style={{ ...stil.inhalt, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 18, overflowWrap: "anywhere" }}>
        <header>
          <h1 style={stil.titel}>Gemeinsamer Bericht</h1>
          <p style={stil.text}>{org.name}</p>
        </header>
        <Bericht id={id} modus={org.modus} einheiten={einheiten} freigaben={freigaben} optionen={getAiCapabilities().optionen} />
      </main>
    </div>
  );
}
