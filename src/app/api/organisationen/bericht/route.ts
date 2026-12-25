import { berichtAuswahl } from "@/lib/bericht";
import { antwort, begrenzeSpeichern, fehler, leseJson, mitMitglied } from "@/lib/konto-http";

/** The combined report without AI. */
export function POST(req: Request) {
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const limit = begrenzeSpeichern(mitglied.id);
    if (limit) return limit;
    const auswahl = berichtAuswahl.safeParse(await leseJson(req));
    if (!auswahl.success) return fehler(400, "UNGUELTIG", "Bitte prüfen Sie Ihre Auswahl.");
    const ergebnis = await dienste.organisationen.bericht(mitglied.id, auswahl.data);
    return ergebnis ? antwort(ergebnis.bericht) : fehler(404, "KEINE_DATEN", "Zu dieser Auswahl gibt es keine Bewertungen. Bitte laden Sie die Seite neu.");
  });
}
