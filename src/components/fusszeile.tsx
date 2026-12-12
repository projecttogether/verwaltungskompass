import Link from "next/link";
import { leseBetreiber, rechtstexte } from "@/lib/inhalte";

const linkStil = { color: "#64d2b4", textDecoration: "none" } as const;

/** Web links open in a new tab; mail links open the mail program. */
const neuerTab = (url: string) => (url.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {});

/**
 * Footer with the operator's lines and links from betreiber.json, then links to the privacy
 * policy and terms when their files exist. Renders nothing when there is none of these.
 * Server component.
 */
export function Fusszeile() {
  const { fusszeile, fusszeilenLinks } = leseBetreiber();
  const texte = rechtstexte();
  const rechtliches = [
    texte.datenschutz && { href: "/datenschutz", text: "Datenschutz" },
    texte.nutzungsbedingungen && { href: "/nutzungsbedingungen", text: "Nutzungsbedingungen" },
  ].filter((eintrag) => !!eintrag);
  const hatLinks = fusszeilenLinks.length + rechtliches.length > 0;
  if (fusszeile.length === 0 && !hatLinks) return null;
  return (
    <footer style={{
      padding: "32px",
      borderTop: "1px solid rgba(255,255,255,0.1)",
      textAlign: "center",
    }}>
      {fusszeile.map(({ text, link }, i) => (
        <p key={i} style={{ fontSize: "13px", color: "#ffffff", margin: i === 0 ? 0 : "8px 0 0" }}>
          {text}
          {link && " "}
          {link && (
            <a href={link.url} {...neuerTab(link.url)} style={linkStil}>
              {link.text}
            </a>
          )}
        </p>
      ))}
      {hatLinks && (
        <nav aria-label="Weitere Links" style={{ fontSize: "13px", margin: fusszeile.length > 0 ? "12px 0 0" : 0, display: "flex", justifyContent: "center", gap: "20px", flexWrap: "wrap" }}>
          {fusszeilenLinks.map(({ text, url }, i) => (
            <a key={`link-${i}`} href={url} {...neuerTab(url)} className="btn-text" style={linkStil}>{text}</a>
          ))}
          {rechtliches.map(({ href, text }) => (
            <Link key={href} href={href} className="btn-text" style={linkStil}>{text}</Link>
          ))}
        </nav>
      )}
    </footer>
  );
}
