import Link from "next/link";
import { anbieterLabel } from "@/lib/ki-auswahl";
import { getAiCapabilities } from "@/lib/ai-config";
import { rechtstexte } from "@/lib/inhalte";
import { seitenKonto } from "@/lib/konto-seite";
import { leseStartseite } from "@/lib/startseite";
import { KontoLink } from "@/components/konto/seitenkopf";
import { Logo } from "@/components/marke";
import { Fusszeile } from "@/components/fusszeile";
import { DatenschutzHinweis } from "@/components/datenschutz-hinweis";
import { StartseitenAbschnitte } from "@/components/startseite/abschnitte";
import styles from "@/components/startseite/startseite.module.css";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { advice, optionen, serverort } = getAiCapabilities();
  const anbieter = new Intl.ListFormat("de", { type: "disjunction" }).format(optionen.map(anbieterLabel));
  const { dienste, mitglied } = await seitenKonto();
  const startseite = leseStartseite(advice);
  return (
    <div style={{
      minHeight: "100vh",
      background: "#00115a",
      display: "flex",
      flexDirection: "column",
      fontFamily: "var(--font-rubik), sans-serif",
    }}>
      {/* Nav */}
      <nav className={styles.rand} style={{ paddingTop: "16px", paddingBottom: "16px" }}>
        <div className={styles.innen} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Logo />
          {dienste && <KontoLink angemeldet={!!mitglied} />}
        </div>
      </nav>

      {/* Hauptinhalt */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <div className={styles.rand} style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          paddingTop: "60px",
          paddingBottom: "72px",
        }}>
          <div className={startseite.einstieg ? `${styles.innen} ${styles.einstieg}` : styles.innen} style={{ width: "100%" }}>
          <div style={{ maxWidth: "620px" }}>

            <h1 className={styles.einstiegTitel}>
              <span>Wie modern ist Ihre Kommunalverwaltung?</span>
            </h1>

            <p style={{
              fontSize: "17px",
              color: "#ffffff",
              lineHeight: 1.75,
              marginBottom: "40px",
              maxWidth: "520px",
              fontFamily: "var(--font-rubik), sans-serif",
            }}>
              {advice
                ? "Erfahren Sie den Modernisierungsreifegrad Ihrer Kommunalverwaltung. Erhalten Sie anschließend kostenlose, individualisierte Empfehlungen."
                : "Erfahren Sie den Modernisierungsreifegrad Ihrer Kommunalverwaltung. Beantworten Sie 15 Fragen und erhalten Sie Ihre Auswertung direkt im Anschluss."}
            </p>

            <div style={{ marginBottom: "48px", borderLeft: "3px solid #64d2b4", paddingLeft: "18px" }}>
              <p style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "#64d2b4",
                letterSpacing: "0.08em",
                marginBottom: "8px",
                }}>
                Für wen ist das?
              </p>
              <p style={{
                fontSize: "15px",
                color: "#ffffff",
                lineHeight: 1.75,
                margin: 0,
              }}>
                Für alle Verwaltungsmitarbeitenden einer Kommune, die verstehen möchten, wo ihre Verwaltung heute steht, was zur Modernisierung beitragen kann und was sich verändern sollte — auch wenn es nicht in den eigenen Händen liegt.
              </p>
            </div>

            <Link href="/check" style={{ textDecoration: "none" }}>
              <div className="btn-start" style={{
                display: "inline-block",
                padding: "15px 36px",
                background: "#64d2b4",
                color: "#00115a",
                borderRadius: "8px",
                fontSize: "15px",
                fontWeight: 600,
                cursor: "pointer",
                fontFamily: "var(--font-rubik), sans-serif",
                transition: "background 0.15s, transform 0.1s",
              }}>
                Zum Check →
              </div>
            </Link>

            <p style={{ marginTop: "14px", fontSize: "13px", color: "#ffffff" }}>
              Kostenlos, ohne Anmeldung.
            </p>
            <DatenschutzHinweis variante="kurz" kiAnbieter={anbieter || null} serverort={serverort} konten={!!dienste} datenschutzSeite={rechtstexte().datenschutz}
              style={{ marginTop: "8px", maxWidth: "520px", fontSize: "12px", lineHeight: 1.6, color: "rgba(255,255,255,0.75)" }} />
          </div>
          {startseite.einstieg && (
            <div className={styles.einstiegBild}>
              {/* eslint-disable-next-line @next/next/no-img-element -- operator image from public/marke/, size unknown */}
              <img src={startseite.einstieg.bild.src} alt={startseite.einstieg.bild.alt} fetchPriority="high" decoding="async" />
            </div>
          )}
          </div>
        </div>

        {/* Abschnitte unter dem Start, aus startseite.json */}
        <StartseitenAbschnitte ansicht={startseite} />
      </main>

      <Fusszeile />
    </div>
  );
}
