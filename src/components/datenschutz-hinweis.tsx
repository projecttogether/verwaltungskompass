import type { CSSProperties } from "react";

export interface DatenschutzAngaben {
  /** Company name of the configured AI provider, or null when AI is off. */
  kiAnbieter: string | null;
  /** Member accounts are enabled, so signed-in members' assessments are saved on the server. */
  konten: boolean;
  /** /datenschutz exists, so the notice can link to it. */
  datenschutzSeite: boolean;
}

const link: CSSProperties = { color: "#64d2b4", textDecoration: "underline", textUnderlineOffset: "2px" };

/**
 * What happens with the entered data. Shown on the start page (`kurz`) and on the first step of
 * /check (`ausfuehrlich`), before anything reaches the AI provider, and under the chat input
 * (`chat`). It only mentions AI when AI is configured, and never promises that data stays local.
 */
export function DatenschutzHinweis({ kiAnbieter, konten, datenschutzSeite, variante, style }: DatenschutzAngaben & {
  variante: "kurz" | "ausfuehrlich" | "chat";
  style?: CSSProperties;
}) {
  const fortschritt = " Bei Änderungen erhält der Anbieter die bisherigen Maßnahmen mit ihren Fixierungen."
    + (konten ? " Er erhält auch Titel und Status ausgewählter Maßnahmen. Notizen bleiben im Konto." : "");
  if (variante === "chat") {
    if (!kiAnbieter) return null;
    return (
      <p style={style}>
        Ihre Nachrichten gehen über unseren Server an {kiAnbieter}.{fortschritt} Bitte geben Sie keine vertraulichen oder personenbezogenen Daten ein.
      </p>
    );
  }
  const kurz = variante === "kurz";
  // Opens in a new tab from /check, where the fields typed so far are not yet in tab storage.
  const verweis = datenschutzSeite && (
    <>
      {" "}
      <a href="/datenschutz" style={link} {...(kurz ? {} : { target: "_blank", rel: "noopener" })}>
        {kurz ? "Mehr zum Datenschutz" : "Mehr in den Datenschutzhinweisen"}
      </a>
    </>
  );
  if (kurz) {
    return (
      <p style={style}>
        {konten ? "Ohne Anmeldung wird Ihr Fortschritt nur in diesem Browser-Tab gespeichert." : "Ihr Fortschritt wird nur in diesem Browser-Tab gespeichert."}
        {kiAnbieter && ` Für die KI-Funktionen sendet unser Server Ihre Angaben, Antworten und Nachrichten an ${kiAnbieter}.${fortschritt}`}
        {verweis}
      </p>
    );
  }
  return (
    <p style={style}>
      <strong>Datenschutz:</strong>{" "}
      {konten
        ? "Ohne Anmeldung werden Ihre Angaben und Antworten nur in diesem Browser-Tab gespeichert, mit Anmeldung in Ihrem Konto."
        : "Ihre Angaben und Antworten werden nur in diesem Browser-Tab gespeichert."}
      {kiAnbieter && ` Sobald Sie die Auswertung oder direkt die Beratung starten, sendet unser Server Ihre Angaben zu Kommune, Ebene, Fachbereich und Funktion, Ihre Antworten und Ihre Nachrichten an den KI-Anbieter ${kiAnbieter}.${fortschritt} Bitte geben Sie keine vertraulichen oder personenbezogenen Daten ein.`}
      {verweis}
    </p>
  );
}
