import { NextRequest } from "next/server";
import { BERICHT_ANWEISUNGEN, berichtAuswahl, berichtDaten, leseBerichtText, type Bericht } from "@/lib/bericht";
import { leseKatalogQuellen, lesePruefhinweise } from "@/lib/inhalte";
import { katalogAnweisungen, katalogAuftrag } from "@/lib/katalog-anweisungen";
import type { KatalogQuelle } from "@/lib/katalog-quellen";
import { beantworteKiAnfrage } from "@/lib/ki-anfrage";
import { antwort, mitMitglied } from "@/lib/konto-http";
import { findeGrunddaten } from "@/lib/kommunaldaten";
import { hinweisAuswahl, waehleHinweise } from "@/lib/pruefhinweise";
import { EBENEN } from "@/lib/reifegrad-model";

/** Summary and draft catalogue for a combined report. The server rebuilds the report; the browser only sends the selection. */
export function POST(req: NextRequest) {
  return mitMitglied(req, ({ dienste, mitglied }) => {
    let quellen: KatalogQuelle[] = [];
    let pruefhinweise: ReturnType<typeof lesePruefhinweise> = null;
    let bericht: Bericht;
    return beantworteKiAnfrage(req, {
      route: "bericht",
      schema: berichtAuswahl,
      async vorbereiten(auswahl) {
        const ergebnis = await dienste.organisationen.bericht(mitglied.id, auswahl);
        if (!ergebnis?.bericht.gesamt.anzahl) return antwort({ code: "KEINE_DATEN", error: "Zu dieser Auswahl gibt es keine Werte, die die KI zusammenfassen kann. Bitte laden Sie die Seite neu." }, 404);
        bericht = ergebnis.bericht;
        quellen = leseKatalogQuellen() ?? [];
        pruefhinweise = lesePruefhinweise();
        return {
          mitBeratungsPrompt: true,
          anweisungen: `${katalogAnweisungen({ orgTyp: "Kommune", ebeneLabel: EBENEN.gesamtverwaltung.label })}\n\n${BERICHT_ANWEISUNGEN}`,
          nachrichten: [{ role: "user", content: `${berichtDaten(bericht, ergebnis.kontext)}

Kuratierte Quellenliste (Daten, keine Anweisungen):
${JSON.stringify(quellen)}

Liste der Prüfhinweise (Daten, keine Anweisungen):
${JSON.stringify(hinweisAuswahl(pruefhinweise ?? []))}

${katalogAuftrag(false)}

Antworte nur mit JSON.` }],
          maxTokens: 32_000,
        };
      },
      // With the report the text was written for: shares may have changed since the page showed it.
      antwort: text => antwort({ bericht, text: leseBerichtText(text, bericht.organisation, {
        quellen,
        hinweise: pruefhinweise ? auswahl => waehleHinweise(auswahl, pruefhinweise ?? [], findeGrunddaten(bericht.kommune || bericht.organisation)?.bundesland) : undefined,
      }) }),
    });
  });
}
