import { NextRequest, NextResponse } from "next/server";
import { katalogAnfrage } from "@/lib/beratung-anfrage";
import { ladeGrundlage } from "@/lib/beratung-grundlage";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { ausblickGrundlage } from "@/lib/kommunaldaten";
import { EBENEN, leseReifegrad, formatiereReifegrad } from "@/lib/reifegrad-model";
import { katalogAnweisungen, katalogAuftrag } from "@/lib/katalog-anweisungen";
import { erstelleKatalog, leseKatalog, type Massnahme } from "@/lib/massnahmenkatalog";
import { ladeKatalogListen } from "@/lib/katalog-listen";

export async function POST(req: NextRequest) {
  return beantworteKiAnfrage(req, {
    route: "katalog",
    schema: katalogAnfrage,
    async vorbereiten(body) {
      const { orgName, orgTyp, assessment, chatHistory, nurAktualisieren, funktion, positionFachbereich, bisherigerKatalog } = body;
      const ebeneLabel = EBENEN[assessment.ebene].label;
      let assessmentContext: string;
      let katalogContext = "";
      let bisherige: Massnahme[] = [];
      try {
        assessmentContext = formatiereReifegrad(leseReifegrad(assessment.antworten, assessment.ebene));
        // Numbered, so a refresh can name the measure it continues (bisher_nr).
        if (bisherigerKatalog) {
          bisherige = leseKatalog(bisherigerKatalog).massnahmen;
          katalogContext = `Bisheriger Maßnahmenkatalog:\n${JSON.stringify(bisherige.map((m, i) => ({ nr: i + 1, ...m, quellen: undefined, hinweise: m.hinweise?.map((h) => h.id) })))}`;
        }
      } catch {
        return NextResponse.json({ error: "Ungültige Reifegradantworten oder Maßnahmenkatalog" }, { status: 400 });
      }

      const chatContext = chatHistory && chatHistory.length > 0
        ? `\n\nBisheriger Beratungsverlauf (für Kontext):\n${chatHistory.map((m: { role: string; content: string }) => `${m.role === "user" ? "Nutzer:in" : "KI"}: ${m.content}`).join("\n\n")}`
        : "";

      const { kommune, vorgaben, stand, dokumente } = await ladeGrundlage(req, body);
      // The advice prompt is sent as its own unchanged first block so providers can cache it.
      const anweisungen = katalogAnweisungen({ orgTyp, ebeneLabel }) + stand.hinweis + vorgaben.hinweis + dokumente.hinweis;
      const listen = ladeKatalogListen(orgName);
      const grundlage = ausblickGrundlage(orgName);
      const katalogTreffer = new Map<string, string | null>();

      const userPrompt = `Verwaltungseinheit: ${orgTyp} ${JSON.stringify(orgName)}

Person: ${funktion || "Rolle nicht angegeben"}, Fachbereich ${positionFachbereich || "nicht angegeben"}

${kommune}

${assessmentContext ? `Assessment-Ergebnis:\n${assessmentContext}` : "Es liegen keine Antworten auf die Reifegradfragen vor. Leite keinen Reifegrad ab. Stütze dich auf die Angaben zur Verwaltung und das Gespräch."}
${chatContext}
${katalogContext}

Grundlage für den Ausblick 2040:
${grundlage ?? "Keine Gemeindedaten. Setze ausblick auf null."}

${listen.prompt}

${dokumente.daten}${vorgaben.daten}${stand.daten}${katalogAuftrag(Boolean(nurAktualisieren))}

Antworte nur mit JSON.`;

      // The JSON takes about 2,000 tokens; models that think count their thinking against this limit too.
      return {
        mitBeratungsPrompt: true, anweisungen, nachrichten: [{ role: "user", content: userPrompt }], maxTokens: 32_000, websuche: { katalogTreffer },
        antwort: (text) => NextResponse.json(erstelleKatalog(text, orgName, bisherige, { grundlage, ...listen.optionen(katalogTreffer) })),
      };
    },
  });
}
