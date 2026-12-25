import { redirect } from "next/navigation";
import Check, { type KontoStart } from "@/components/check/check";
import { getAiCapabilities } from "@/lib/ai-config";
import { rechtstexte } from "@/lib/inhalte";
import { seitenKonto } from "@/lib/konto-seite";

export const dynamic = "force-dynamic";

type Parameter = { bewertung?: string; neu?: string; speichern?: string; organisation?: string };

export default async function CheckPage({ searchParams }: { searchParams: Promise<Parameter> }) {
  const parameter = await searchParams;
  const { dienste, mitglied } = await seitenKonto();
  const konto: KontoStart = {
    aktiv: dienste !== null,
    mitglied: null,
    bewertung: null,
    organisationen: [],
    vorbereitung: null,
    angefragt: dienste && parameter.bewertung ? parameter.bewertung : null,
    neu: parameter.neu === "1",
    speichern: parameter.speichern === "1",
  };
  // The organisation's details and visibility mode come first, so starting there needs a sign-in.
  if (dienste && !mitglied && konto.neu && parameter.organisation) {
    redirect(`/anmelden?weiter=${encodeURIComponent(`/check?neu=1&organisation=${encodeURIComponent(parameter.organisation)}`)}`);
  }
  if (dienste && mitglied) {
    const vorgemerkt = mitglied.loeschungBeantragtAm !== null;
    konto.mitglied = { vorgemerkt, profil: null };
    if (!vorgemerkt) {
      try {
        konto.mitglied.profil = await dienste.konten.profil(mitglied.id);
        konto.organisationen = await dienste.organisationen.liste(mitglied.id);
        if (parameter.organisation && konto.neu) konto.vorbereitung = await dienste.organisationen.vorbereitung(mitglied.id, parameter.organisation);
        if (parameter.bewertung) {
          const gespeichert = await dienste.bewertungen.lade(mitglied.id, parameter.bewertung);
          if (gespeichert?.stand) konto.bewertung = { id: gespeichert.id, vorherigeId: gespeichert.vorherigeId, revision: gespeichert.revision, stand: gespeichert.stand };
        }
      } catch (error) {
        // The assessment must keep working when the database is unavailable.
        console.error("Kontodaten für /check nicht lesbar:", error);
      }
    }
  }
  const { optionen, serverort } = getAiCapabilities();
  const datenschutz = { konten: konto.aktiv, datenschutzSeite: rechtstexte().datenschutz };
  return <Check optionen={optionen} serverort={serverort} konto={konto} datenschutz={datenschutz} />;
}
