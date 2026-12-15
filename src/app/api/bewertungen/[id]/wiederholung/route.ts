import { z } from "zod";
import { antwort, begrenzeSpeichern, erstellAntwort, fehler, leseJson, mitMitglied } from "@/lib/konto-http";

type Kontext = { params: Promise<{ id: string }> };
const erinnerung = z.strictObject({ monate: z.literal([3, 6]).nullable() });

export async function POST(req: Request, { params }: Kontext) {
  const { id } = await params;
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const begrenzt = begrenzeSpeichern(mitglied.id);
    if (begrenzt) return begrenzt;
    return erstellAntwort(await dienste.bewertungen.erstelle(mitglied.id, id));
  });
}

export async function PUT(req: Request, { params }: Kontext) {
  const { id } = await params;
  return mitMitglied(req, async ({ dienste, mitglied }) => {
    const begrenzt = begrenzeSpeichern(mitglied.id);
    if (begrenzt) return begrenzt;
    const eingabe = erinnerung.safeParse(await leseJson(req));
    if (!eingabe.success) return fehler(400, "UNGUELTIG", "Bitte wählen Sie 3 oder 6 Monate oder schalten Sie die Erinnerung aus.");
    const termin = await dienste.erinnerungen.setze(mitglied.id, id, eingabe.data.monate);
    return termin ? antwort(termin) : fehler(404, "NICHT_GEFUNDEN", "Bewertung nicht gefunden.");
  });
}
