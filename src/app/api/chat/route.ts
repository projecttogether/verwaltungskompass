import { NextRequest, NextResponse } from "next/server";
import { chatAnfrage } from "@/lib/beratung-anfrage";
import { ladeGrundlage } from "@/lib/beratung-grundlage";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { leseReifegrad, formatiereReifegrad, formatiereSchwaechstenBereich, EBENEN } from "@/lib/reifegrad-model";
import { CHAT_PRUEFUNG } from "@/lib/beratung-protokoll";

export async function POST(req: NextRequest) {
  return beantworteKiAnfrage(req, {
    route: "chat",
    schema: chatAnfrage,
    async vorbereiten(body) {
      const { orgName, orgTyp, assessment, messages, funktion, positionFachbereich } = body;
      let assessmentContext: string;
      try {
        const ergebnis = leseReifegrad(assessment.antworten, assessment.ebene);
        assessmentContext = [formatiereReifegrad(ergebnis), formatiereSchwaechstenBereich(ergebnis)].filter(Boolean).join("\n\n");
      } catch {
        return NextResponse.json({ error: "Ungültige Reifegradantworten" }, { status: 400 });
      }

      const { kommune, vorgaben, stand, dokumente } = await ladeGrundlage(req, body);
      let anweisungen = `---\n\n## Kontext: Aktuelle Beratungssituation\n\nDu berätst gerade: ${orgTyp} ${JSON.stringify(orgName)}`;
      anweisungen += `\n\nGewählte Ebene: ${EBENEN[assessment.ebene].label}`;
      anweisungen += `\n\nPerson: ${funktion || "Rolle nicht angegeben"}, Fachbereich ${positionFachbereich || "nicht angegeben"}`;
      anweisungen += `\n\n${kommune}`;
      anweisungen += assessmentContext
        ? `\n\n## Assessment-Ergebnisse\n\nDas Assessment liegt vor. Deine erste Antwort folgt deshalb dem Aufbau aus „Einstieg in die Beratung“, ohne vorher etwas zu fragen.\n\n${assessmentContext}\n\nNutze diese Daten als Ausgangspunkt der Beratung und ordne den Stand in eigenen Worten ein, ohne einzelne Fragen, Antwortstufen oder Prozentwerte zu zitieren. Schließe Empfehlungen mit einem ersten Schritt, den die Person sofort gehen kann.`
        : `\n\nEs liegen keine Antworten auf die Reifegradfragen vor. Leite daraus keinen Reifegrad und keine Stärken oder Schwächen ab.`;
      if (!assessmentContext) {
        anweisungen += messages.length === 1
          ? " Deine erste Antwort ist auch bei bekannter Rolle eine einzelne RÜCKFRAGE mit drei Optionen zum wichtigsten offenen Punkt, etwa dem konkreten Anliegen."
          : " Nutze das bisherige Gespräch. Kläre eine fehlende Angabe nur, wenn du ohne sie nicht gezielt beraten kannst.";
      }
      anweisungen += `${vorgaben.hinweis}${stand.hinweis}${dokumente.hinweis}\n\n${CHAT_PRUEFUNG}`;
      // What stays the same goes into the first message, so the cached conversation stays the same from turn to turn.
      const erste = messages.find(m => m.role === "user")!;
      erste.content = vorgaben.daten + erste.content;
      const letzte = messages[messages.length - 1];
      letzte.content = dokumente.daten + stand.daten + letzte.content;

      return { mitBeratungsPrompt: true, anweisungen, nachrichten: messages, maxTokens: 12_000, verlaufCachen: true, websuche: "chat" };
    },
  });
}
