import { antwort, begrenzeSpeichern, fehler, kontoLimiter, leseJson, mitMitglied } from "@/lib/konto-http";
import { orgAktion } from "@/lib/organisation";

export function POST(req: Request) {
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const limit = begrenzeSpeichern(mitglied.id);
    if (limit) return limit;
    const aktion = orgAktion.safeParse(await leseJson(req));
    if (!aktion.success) return fehler(400, "UNGUELTIG", "Bitte prüfen Sie Ihre Eingaben.");
    if (aktion.data.aktion === "einladen") {
      const warten = kontoLimiter().zaehle(`einladung:${mitglied.id}`, { max: 30, fensterMs: 60 * 60_000 });
      if (warten !== null) return fehler(429, "RATE_LIMITED", "Zu viele Einladungen. Bitte versuchen Sie es später erneut.");
    }
    const ergebnis = await dienste.organisationen.ausfuehren(mitglied, aktion.data);
    return "fehler" in ergebnis ? fehler(400, "ORGANISATION", ergebnis.fehler) : antwort(ergebnis);
  });
}
