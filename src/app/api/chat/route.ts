import { DOKUMENT_HINWEIS, dokumentKontext } from "@/lib/dokumente";
import { NextRequest, NextResponse } from "next/server";
import { chatAnfrage, VORGABEN_HINWEIS, vorgabenKontext } from "@/lib/beratung-anfrage";
import { massnahmenstand, FORTSCHRITT_HINWEIS } from "@/lib/fortschritt-beratung";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { findeGrunddaten, formatiereKommunaldaten, formatiereVergleichskommunen } from "@/lib/kommunaldaten";
import { getKommunalpolitik, formatiereKommunalpolitik, WARTEZEIT_BERATUNG_MS } from "@/lib/kommunalpolitik";
import { leseReifegrad, formatiereReifegrad, formatiereSchwaechstenBereich, EBENEN } from "@/lib/reifegrad-model";
import { CHAT_PRUEFUNG } from "@/lib/beratung-protokoll";

export async function POST(req: NextRequest) {
  return beantworteKiAnfrage(req, {
    route: "chat",
    schema: chatAnfrage,
    async vorbereiten({ dokumente, bewertungId, orgName, orgTyp, vorgaben, assessment, messages, funktion, positionFachbereich }) {
      let assessmentContext: string;
      try {
        const ergebnis = leseReifegrad(assessment.antworten, assessment.ebene);
        assessmentContext = [formatiereReifegrad(ergebnis), formatiereSchwaechstenBereich(ergebnis)].filter(Boolean).join("\n\n");
      } catch {
        return NextResponse.json({ error: "Ungültige Reifegradantworten" }, { status: 400 });
      }

      let anweisungen = `---\n\n## Kontext: Aktuelle Beratungssituation\n\nDu berätst gerade: ${orgTyp} ${JSON.stringify(orgName)}`;
      anweisungen += `\n\nGewählte Ebene: ${EBENEN[assessment.ebene].label}`;
      anweisungen += `\n\nPerson: ${funktion || "Rolle nicht angegeben"}, Fachbereich ${positionFachbereich || "nicht angegeben"}`;
      anweisungen += `\n\n${formatiereKommunaldaten(orgName)}${formatiereVergleichskommunen(orgName)}`;
      const ags = findeGrunddaten(orgName)?.ags;
      if (ags) anweisungen += `\n\n${formatiereKommunalpolitik(await getKommunalpolitik().fuerBeratung(ags, WARTEZEIT_BERATUNG_MS))}`;
      anweisungen += assessmentContext
        ? `\n\n## Assessment-Ergebnisse\n\nDas Assessment liegt vor. Deine erste Antwort folgt deshalb dem Aufbau aus „Einstieg in die Beratung“, ohne vorher etwas zu fragen.\n\n${assessmentContext}\n\nNutze diese Daten als Ausgangspunkt der Beratung und ordne den Stand in eigenen Worten ein, ohne einzelne Fragen, Antwortstufen oder Prozentwerte zu zitieren. Schließe Empfehlungen mit einem ersten Schritt, den die Person sofort gehen kann.`
        : `\n\nEs liegen keine Antworten auf die Reifegradfragen vor. Leite daraus keinen Reifegrad und keine Stärken oder Schwächen ab.`;
      if (!assessmentContext) {
        anweisungen += messages.length === 1
          ? " Deine erste Antwort ist auch bei bekannter Rolle eine einzelne RÜCKFRAGE mit drei Optionen zum wichtigsten offenen Punkt, etwa dem konkreten Anliegen."
          : " Nutze das bisherige Gespräch. Kläre eine fehlende Angabe nur, wenn du ohne sie nicht gezielt beraten kannst.";
      }
      const stand = await massnahmenstand(req, bewertungId, { orgName, ...(vorgaben ? { vorgaben } : {}), funktion, positionFachbereich, ebene: assessment.ebene });
      if (vorgaben) {
        anweisungen += `\n\n${VORGABEN_HINWEIS}`;
        // In the first message, so the cached conversation stays the same from turn to turn.
        const erste = messages.find(m => m.role === "user")!;
        erste.content = vorgabenKontext(vorgaben) + erste.content;
      }
      if (stand) {
        anweisungen += `\n\n${FORTSCHRITT_HINWEIS}`;
        const letzte = messages[messages.length - 1];
        letzte.content = stand + letzte.content;
      }
      if (dokumente?.length) {
        anweisungen += `\n\n${DOKUMENT_HINWEIS}`;
        const letzte = messages[messages.length - 1];
        letzte.content = dokumentKontext(dokumente) + letzte.content;
      }
      anweisungen += `\n\n${CHAT_PRUEFUNG}`;

      return { mitBeratungsPrompt: true, anweisungen, nachrichten: messages, maxTokens: 12_000, verlaufCachen: !dokumente?.length, websuche: dokumente?.length ? undefined : "chat" };
    },
  });
}
