const pfade = {
  anzeigen: "M4 6l4 4 4-4",
  ausblenden: "M4 10l4-4 4 4",
  haken: "M2 8l4 4L14 4",
  bearbeiten: "M2 14l1-4 8-8 3 3-8 8-4 1zm7-10 3 3",
  liste: "M2 4h1m3 0h8M2 8h1m3 0h8M2 12h1m3 0h8",
  aktualisieren: "M14 2v5H9m5 0a6 6 0 1 0-1 4",
};

export function Symbol({ name }: { name: keyof typeof pfade }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline", verticalAlign: "-2px" }}>
      <path d={pfade[name]} />
    </svg>
  );
}

export function AufklappText({ offen, details }: { offen: boolean; details?: boolean }) {
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      {details ? (offen ? "Details ausblenden" : "Details anzeigen") : (offen ? "Ausblenden" : "Anzeigen")}{" "}
      <Symbol name={offen ? "ausblenden" : "anzeigen"} />
    </span>
  );
}
