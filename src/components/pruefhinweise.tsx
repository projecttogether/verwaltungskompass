import { HINWEIS_TITEL, hinweisZeilen, type Pruefhinweis } from "@/lib/pruefhinweise";

export function Pruefhinweise({ hinweise }: { hinweise?: Pruefhinweis[] }) {
  const zeilen = hinweisZeilen(hinweise);
  if (!zeilen.length) return null;
  return (
    <div style={{ fontSize: "12px", lineHeight: 1.5, color: "#1a2e5a", background: "#fff", borderLeft: "3px solid #15498c", borderRadius: "4px", padding: "8px 10px", marginTop: "8px", overflowWrap: "anywhere" }}>
      <strong>{HINWEIS_TITEL}</strong>
      {zeilen.map(({ titel, text, grundlagen }) => (
        <div key={titel} style={{ marginTop: "6px" }}>
          <strong>{titel}:</strong> {text}
          {grundlagen.map(({ text, url }) => (
            <div key={text} style={{ marginTop: "2px", color: "#374151" }}>
              {url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "#15498c", textDecoration: "underline", textUnderlineOffset: "2px" }}>
                  {text}
                </a>
              ) : text}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
