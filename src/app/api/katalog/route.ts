import { NextRequest, NextResponse } from "next/server";
import { katalogAnfrage } from "@/lib/beratung-anfrage";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { ausblickGrundlage, findeGrunddaten, formatiereKommunaldaten } from "@/lib/kommunaldaten";
import { getKommunalpolitik, formatiereKommunalpolitik, WARTEZEIT_BERATUNG_MS } from "@/lib/kommunalpolitik";
import { EBENEN, leseReifegrad, formatiereReifegrad } from "@/lib/reifegrad-model";
import { katalogAnweisungen, katalogAuftrag } from "@/lib/katalog-anweisungen";
import { erstelleKatalog, leseKatalog } from "@/lib/massnahmenkatalog";

export async function POST(req: NextRequest) {
  return beantworteKiAnfrage(req, {
    route: "katalog",
    schema: katalogAnfrage,
    async vorbereiten({ orgName, orgTyp, assessment, chatHistory, nurAktualisieren, funktion, positionFachbereich, bisherigerKatalog }) {
      const ebeneLabel = EBENEN[assessment.ebene].label;
      let assessmentContext: string;
      let katalogContext = "";
      try {
        assessmentContext = formatiereReifegrad(leseReifegrad(assessment.antworten, assessment.ebene));
        // Numbered, so a refresh can name the measure it continues (bisher_nr).
        if (bisherigerKatalog) katalogContext = `Bisheriger Maßnahmenkatalog:\n${JSON.stringify(leseKatalog(bisherigerKatalog).massnahmen.map((m, i) => ({ nr: i + 1, ...m })))}`;
      } catch {
        return NextResponse.json({ error: "Ungültige Reifegradantworten oder Maßnahmenkatalog" }, { status: 400 });
      }

      const chatContext = chatHistory && chatHistory.length > 0
        ? `\n\nBisheriger Beratungsverlauf (für Kontext):\n${chatHistory.map((m: { role: string; content: string }) => `${m.role === "user" ? "Nutzer:in" : "KI"}: ${m.content}`).join("\n\n")}`
        : "";

      const ags = findeGrunddaten(orgName)?.ags;
      const kommunalpolitik = ags ? `\n\n${formatiereKommunalpolitik(await getKommunalpolitik().fuerBeratung(ags, WARTEZEIT_BERATUNG_MS))}` : "";

      // The advice prompt is sent as its own unchanged first block so providers can cache it.
      const anweisungen = katalogAnweisungen({ orgTyp, ebeneLabel });

      const userPrompt = `Verwaltungseinheit: ${orgTyp} "${orgName}"

Person: ${funktion || "Rolle nicht angegeben"}, Fachbereich ${positionFachbereich || "nicht angegeben"}

${formatiereKommunaldaten(orgName)}${kommunalpolitik}

Assessment-Ergebnis:
${assessmentContext}
${chatContext}
${katalogContext}

Grundlage für den Ausblick 2040:
${ausblickGrundlage(orgName) ?? "Keine Gemeindedaten. Setze ausblick auf null."}

${katalogAuftrag(Boolean(nurAktualisieren))}

Antworte nur mit JSON.`;

      // The JSON takes about 2,000 tokens; models that think count their thinking against this limit too.
      return { mitBeratungsPrompt: true, anweisungen, nachrichten: [{ role: "user", content: userPrompt }], maxTokens: 32_000 };
    },
    antwort: (text, { orgName, bisherigerKatalog }) =>
      NextResponse.json(erstelleKatalog(text, orgName, bisherigerKatalog ? leseKatalog(bisherigerKatalog).massnahmen : [], {
        grundlage: ausblickGrundlage(orgName),
      })),
  });
}
