// Fixed names only. Never send a URL, an answer, an exact time or an identifier.
export const SEITEN = {
  "/": "Startseite",
  "/check": "Check",
  "/anmelden": "Anmelden",
  "/konto": "Mein Bereich",
  "/konto/vergleich": "Vergleich",
  "/datenschutz": "Datenschutz",
  "/nutzungsbedingungen": "Nutzungsbedingungen",
};

export const AKTIONEN = {
  start: "Check begonnen",
  kontext: "Angaben abgeschlossen",
  beratung: "Beratung gestartet",
  katalog: "Katalog erstellt",
  export: "PDF exportiert",
  anmeldung: "Angemeldet",
};

export const DAUER = {
  "ergebnis:unter5": "Unter 5 Min.",
  "ergebnis:5bis15": "5 bis unter 15 Min.",
  "ergebnis:15bis30": "15 bis unter 30 Min.",
  "ergebnis:ab30": "Ab 30 Min.",
  "ergebnis:unbekannt": "Ohne Zeitangabe",
};

export type Ereignis = keyof typeof SEITEN | keyof typeof AKTIONEN | keyof typeof DAUER | `frage:${number}`;

export function ergebnisEreignis(dauerMs: number | null): keyof typeof DAUER {
  if (dauerMs === null) return "ergebnis:unbekannt";
  const minuten = dauerMs / 60_000;
  return minuten < 5 ? "ergebnis:unter5" : minuten < 15 ? "ergebnis:5bis15" : minuten < 30 ? "ergebnis:15bis30" : "ergebnis:ab30";
}
