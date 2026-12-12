import { antwort, begrenzeSpeichern, fehler, leseJson, mitMitglied, speicherVoll } from "@/lib/konto-http";
import { aenderungSchema, MAX_AUSWAHL } from "@/lib/fortschritt";

type Kontext = { params: Promise<{ id: string }> };
const nichtGefunden = () => fehler(404, "NICHT_GEFUNDEN", "Bewertung nicht gefunden.");

export async function GET(req: Request, { params }: Kontext) {
  const { id } = await params;
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const fortschritt = await dienste.bewertungen.fortschritt(mitglied.id, id);
    return fortschritt ? antwort({ fortschritt }) : nichtGefunden();
  });
}

export async function PUT(req: Request, { params }: Kontext) {
  const { id } = await params;
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const begrenzt = begrenzeSpeichern(mitglied.id);
    if (begrenzt) return begrenzt;
    const eingabe = aenderungSchema.safeParse(await leseJson(req));
    if (!eingabe.success) return fehler(400, "UNGUELTIG", "Ungültige Maßnahme, Status oder Notiz.");
    const fortschritt = await dienste.bewertungen.aendereFortschritt(mitglied.id, id, eingabe.data);
    if (fortschritt === "nicht-gefunden") return nichtGefunden();
    if (fortschritt === "konflikt") return fehler(409, "KONFLIKT", "Der gespeicherte Katalog oder Status weicht ab. Bitte laden Sie die Bewertung neu.");
    if (fortschritt === "zu-viele") return fehler(409, "ZU_VIELE", `Sie können pro Bewertung bis zu ${MAX_AUSWAHL} Maßnahmen verfolgen.`);
    if (fortschritt === "voll") return speicherVoll();
    return antwort({ fortschritt });
  });
}
