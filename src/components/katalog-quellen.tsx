import { quellenZeilen, type KatalogQuelle } from "@/lib/katalog-quellen";

export function KatalogQuellen({ quellen }: { quellen?: KatalogQuelle[] }) {
  const zeilen = quellenZeilen(quellen);
  if (!zeilen.length) return null;
  return (
    <div style={{ fontSize: "12px", lineHeight: 1.5, color: "#374151", marginTop: "8px", overflowWrap: "anywhere" }}>
      <strong>Quellen</strong>
      {zeilen.map(({ text, url }, i) => (
        <div key={i} style={{ marginTop: "3px" }}>
          {url ? (
            <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "#15498c", textDecoration: "underline", textUnderlineOffset: "2px" }}>
              {text} · {new URL(url).hostname}
            </a>
          ) : text}
        </div>
      ))}
    </div>
  );
}
