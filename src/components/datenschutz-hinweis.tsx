import type { CSSProperties } from "react";

export interface DatenschutzAngaben {
  /** Selected recipient, or the available recipients on the home page. */
  kiAnbieter: string | null;
  serverort?: string | null;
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
export function DatenschutzHinweis({ kiAnbieter, serverort, konten, datenschutzSeite, variante, style }: DatenschutzAngaben & {
  variante: "kurz" | "ausfuehrlich" | "chat";
  style?: CSSProperties;
}) {
  const fortschritt = " Bei Änderungen erhält der Anbieter die bisherigen Maßnahmen mit ihren Fixierungen."
    + (konten ? " Er erhält auch Titel und Status ausgewählter Maßnahmen. Notizen bleiben im Konto." : "");
  const kurz = variante === "kurz";
  // Opens in a new tab from /check, where the fields typed so far are not yet in tab storage.
  const verweis = datenschutzSeite && (
    <>
      {" "}
      <a href="/datenschutz" style={link} {...(kurz ? {} : { target: "_blank", rel: "noopener" })}>
        {variante === "chat" ? "Datenschutz" : kurz ? "Mehr zum Datenschutz" : "Mehr in den Datenschutzhinweisen"}
      </a>
    </>
  );
  if (variante === "chat") {
    if (!kiAnbieter) return null;
    return (
      <p style={style}>
        {kiAnbieter} erhält Ihre Angaben, Antworten und Nachrichten.{fortschritt} Bitte keine vertraulichen oder personenbezogenen Daten eingeben.{verweis}
      </p>
    );
  }
  if (kurz) {
    return (
      <p style={style}>
        {konten ? "Ohne Anmeldung speichern wir Ihren Fortschritt nur in diesem Browser-Tab." : "Wir speichern Ihren Fortschritt nur in diesem Browser-Tab."}
        {kiAnbieter && ` Sie können den Check ohne KI nutzen. Für KI-Funktionen sendet unser Server${serverort ? ` in ${serverort}` : ""} Ihre Angaben, Antworten und Nachrichten je nach Auswahl an ${kiAnbieter}.${fortschritt}`}
        {verweis}
      </p>
    );
  }
  return (
    <p style={style}>
      <strong>Datenschutz:</strong>{" "}
      {konten
        ? "Ohne Anmeldung speichern wir Ihren Fortschritt nur in diesem Browser-Tab, mit Anmeldung auch in Ihrem Konto."
        : "Wir speichern Ihren Fortschritt nur in diesem Browser-Tab."}
      {kiAnbieter && ` Sobald Sie die Auswertung oder direkt die Beratung starten, sendet unser Server Ihre Angaben zu Kommune, Ebene, Fachbereich und Funktion, Ihre Antworten und Nachrichten an ${kiAnbieter}.${fortschritt} Für einen Plan erhält der Anbieter die Maßnahme und die angegebene Teamgröße, für eine Vorlage nur Titel und Themenbereich. Bitte geben Sie keine vertraulichen oder personenbezogenen Daten ein.`}
      {verweis}
    </p>
  );
}
