import { antwort, begrenzeSpeichern, erstellAntwort, leseStandAusAnfrage, mitMitglied } from "@/lib/konto-http";

export function GET(req: Request) {
  return mitMitglied(req, async ({ dienste, mitglied }) => antwort({ bewertungen: await dienste.bewertungen.liste(mitglied.id) }));
}

export function POST(req: Request) {
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const begrenzt = begrenzeSpeichern(mitglied.id);
    if (begrenzt) return begrenzt;
    const eingabe = await leseStandAusAnfrage(req);
    if (eingabe instanceof Response) return eingabe;
    const ergebnis = await dienste.bewertungen.erstelle(mitglied.id, eingabe.stand);
    return erstellAntwort(ergebnis);
  });
}
