import { NextRequest, NextResponse } from "next/server";
import { chatAnfrage } from "@/lib/beratung-anfrage";
import { massnahmenstand, FORTSCHRITT_HINWEIS } from "@/lib/fortschritt-beratung";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { findeGrunddaten, formatiereKommunaldaten } from "@/lib/kommunaldaten";
import { getKommunalpolitik, formatiereKommunalpolitik, WARTEZEIT_BERATUNG_MS } from "@/lib/kommunalpolitik";
import { leseReifegrad, formatiereReifegrad, EBENEN } from "@/lib/reifegrad-model";
import { CHAT_PRUEFUNG } from "@/lib/beratung-protokoll";

export async function POST(req: NextRequest) {
  return beantworteKiAnfrage(req, {
    route: "chat",
    schema: chatAnfrage,
    async vorbereiten({ bewertungId, orgName, orgTyp, assessment, messages, funktion, positionFachbereich }) {
      let assessmentContext: string;
      try {
        assessmentContext = formatiereReifegrad(leseReifegrad(assessment.antworten, assessment.ebene));
      } catch {
        return NextResponse.json({ error: "Ungültige Reifegradantworten" }, { status: 400 });
      }

      let anweisungen = `---\n\n## Kontext: Aktuelle Beratungssituation\n\nDu berätst gerade: ${orgTyp} "${orgName}"`;
      anweisungen += `\n\nBewertete Ebene: ${EBENEN[assessment.ebene].label}`;
      anweisungen += `\n\nPerson: ${funktion || "Rolle nicht angegeben"}, Fachbereich ${positionFachbereich || "nicht angegeben"}`;
      anweisungen += `\n\n${formatiereKommunaldaten(orgName)}`;
      const ags = findeGrunddaten(orgName)?.ags;
      if (ags) anweisungen += `\n\n${formatiereKommunalpolitik(await getKommunalpolitik().fuerBeratung(ags, WARTEZEIT_BERATUNG_MS))}`;
      anweisungen += `\n\n## Assessment-Ergebnisse\n\n${assessmentContext}\n\nNutze diese Daten als Ausgangspunkt der Beratung. Beziehe dich konkret auf Stärken und Schwächen. Priorisiere: Was hat den größten Hebel für diese Organisation?`;
      const stand = await massnahmenstand(req, bewertungId, { orgName, funktion, positionFachbereich, ebene: assessment.ebene });
      if (stand) {
        anweisungen += `\n\n${FORTSCHRITT_HINWEIS}`;
        const letzte = messages[messages.length - 1];
        letzte.content = stand + letzte.content;
      }
      anweisungen += `\n\n${CHAT_PRUEFUNG}`;

      return { mitBeratungsPrompt: true, anweisungen, nachrichten: messages, maxTokens: 12_000, verlaufCachen: true, websuche: "chat" };
    },
  });
}
