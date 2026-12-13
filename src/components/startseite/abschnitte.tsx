import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { kartenSpalten, type Link as InhaltLink, type StartseitenAnsicht } from "@/lib/startseite";
import { STUFE_BESCHREIBUNG } from "@/lib/reifegrad-model";
import { InhaltText } from "./inhalt-text";
import { Sinnbild } from "./sinnbilder";
import { SchrittBild } from "./schritt-bilder";
import styles from "./startseite.module.css";

// Sections below the start. Every text comes from the operator's startseite.json;
// StartseitenAnsicht already leaves out what is hidden for the current AI state.

const extern = (url: string) => (url.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {});

function Ueberschrift({ id, kennzeichen, children }: { id: string; kennzeichen?: string; children: ReactNode }) {
  return (
    <>
      {kennzeichen && <p className={styles.kennzeichen}>{kennzeichen}</p>}
      <h2 id={id} className={styles.titel}>{children}</h2>
    </>
  );
}

function Ablauf({ ablauf, stufen }: { ablauf: NonNullable<StartseitenAnsicht["ablauf"]>; stufen: number }) {
  return (
    <section aria-labelledby="startseite-ablauf" className={styles.innen}>
      <Ueberschrift id="startseite-ablauf">{ablauf.titel}</Ueberschrift>
      {ablauf.text && <InhaltText text={ablauf.text} className={`${styles.text} ${styles.einleitung} ${styles.vorAblauf}`} />}
      {/* role="list" keeps the list semantics in Safari, which drops them without list markers. */}
      <ol role="list" className={styles.ablauf} style={{ "--schritte": ablauf.schritte.length } as CSSProperties}>
        {ablauf.schritte.map((schritt, i) => (
          <li key={schritt.symbol} className={styles.schritt}>
            <div className={styles.schrittBild}>
              <span className={styles.schrittNummer} aria-hidden="true">{i + 1}</span>
              <SchrittBild symbol={schritt.symbol} stufen={stufen} />
            </div>
            <h3 className={styles.schrittTitel}>{schritt.titel}</h3>
            <p className={styles.schrittText}>{schritt.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Hintergrund({ eintraege }: { eintraege: StartseitenAnsicht["hintergrund"] }) {
  return (
    <div className={`${styles.innen} ${styles.raster} ${styles.rasterBreit}`}>
      {eintraege.map(({ titel, text, bilder }, i) => (
        <section
          key={i}
          aria-labelledby={`startseite-hintergrund-${i}`}
          className={bilder ? `${styles.karte} ${styles.karteMitBildern}` : styles.karte}
        >
          <div>
            <h2 id={`startseite-hintergrund-${i}`} className={styles.kartenTitelGross}>{titel}</h2>
            <InhaltText text={text} className={styles.text} />
          </div>
          {bilder && (
            <div className={styles.bilder}>
              {bilder.map(({ src, alt }) => (
                // eslint-disable-next-line @next/next/no-img-element -- operator images from public/marke/, sizes unknown
                <img key={src} src={src} alt={alt} loading="lazy" decoding="async" />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function Vertrauen({ vertrauen }: { vertrauen: NonNullable<StartseitenAnsicht["vertrauen"]> }) {
  return (
    <section aria-labelledby="startseite-vertrauen" className={styles.innen}>
      <Ueberschrift id="startseite-vertrauen" kennzeichen={vertrauen.kennzeichen}>{vertrauen.titel}</Ueberschrift>
      <ul
        role="list"
        className={`${styles.raster} ${styles.rasterKarten}`}
        style={{ "--spalten": kartenSpalten(vertrauen.karten.length) } as CSSProperties}
      >
        {vertrauen.karten.map(({ symbol, titel, text }, i) => (
          <li key={i} className={styles.karte}>
            <div className={styles.symbol}><Sinnbild name={symbol} /></div>
            <h3 className={styles.kartenTitel}>{titel}</h3>
            <InhaltText text={text} className={styles.text} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Datenschutz({ datenschutz }: { datenschutz: NonNullable<StartseitenAnsicht["datenschutz"]> }) {
  return (
    <section aria-labelledby="startseite-datenschutz" className={styles.innen}>
      <Ueberschrift id="startseite-datenschutz">{datenschutz.titel}</Ueberschrift>
      <InhaltText text={datenschutz.text} className={`${styles.text} ${styles.einleitung}`} />
      {datenschutz.seite && (
        <Link href="/datenschutz" className={`${styles.link} ${styles.weiter}`}>Zu den Datenschutzhinweisen</Link>
      )}
    </section>
  );
}

function Stimmen({ stimmen }: { stimmen: NonNullable<StartseitenAnsicht["stimmen"]> }) {
  return (
    <section aria-labelledby="startseite-stimmen" className={styles.innen}>
      <Ueberschrift id="startseite-stimmen">{stimmen.titel}</Ueberschrift>
      {stimmen.zitate.length > 0 && (
        <div className={`${styles.raster} ${styles.rasterBreit}`}>
          {stimmen.zitate.map(({ zitat, name, funktion }, i) => (
            <figure key={i} className={`${styles.karte} ${styles.zitat}`}>
              <blockquote>„{zitat}“</blockquote>
              <figcaption>
                <strong>{name}</strong>
                {funktion}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {stimmen.referenzen.length > 0 && (
        <ul role="list" className={styles.referenzen}>
          {stimmen.referenzen.map(({ name, url, logo }, i) => {
            const klasse = logo ? `${styles.referenz} ${styles.referenzLogo}` : styles.referenz;
            // eslint-disable-next-line @next/next/no-img-element -- operator images from public/marke/, sizes unknown
            const inhalt = logo ? <img src={logo} alt={name} /> : name;
            return (
              <li key={i}>
                {url ? <a href={url} className={klasse} {...extern(url)}>{inhalt}</a> : <span className={klasse}>{inhalt}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Links({ links }: { links: InhaltLink[] }) {
  return (
    <ul role="list" className={styles.links}>
      {links.map(({ text, url }, i) => (
        <li key={i}><a href={url} className={styles.knopf} {...extern(url)}>{text}</a></li>
      ))}
    </ul>
  );
}

function BetreiberUndKontakt({ betreiber, kontakt }: Pick<StartseitenAnsicht, "betreiber" | "kontakt">) {
  return (
    <div className={`${styles.innen} ${styles.raster} ${styles.rasterBreit} ${styles.paar}`}>
      {betreiber && (
        <section aria-labelledby="startseite-betreiber">
          <Ueberschrift id="startseite-betreiber">{betreiber.titel}</Ueberschrift>
          <InhaltText text={betreiber.text} className={styles.text} />
          {betreiber.link && <Links links={[betreiber.link]} />}
        </section>
      )}
      {kontakt && (
        <section aria-labelledby="startseite-kontakt">
          <Ueberschrift id="startseite-kontakt">{kontakt.titel}</Ueberschrift>
          {kontakt.text && <InhaltText text={kontakt.text} className={styles.text} />}
          {kontakt.links.length > 0 && <Links links={kontakt.links} />}
        </section>
      )}
    </div>
  );
}

export function StartseitenAbschnitte({ ansicht }: { ansicht: StartseitenAnsicht }) {
  const { ablauf, hintergrund, vertrauen, datenschutz, stimmen, betreiber, kontakt } = ansicht;
  const baender = [
    ablauf && <Ablauf key="ablauf" ablauf={ablauf} stufen={Object.keys(STUFE_BESCHREIBUNG).length} />,
    hintergrund.length > 0 && <Hintergrund key="hintergrund" eintraege={hintergrund} />,
    vertrauen && <Vertrauen key="vertrauen" vertrauen={vertrauen} />,
    datenschutz && <Datenschutz key="datenschutz" datenschutz={datenschutz} />,
    stimmen && <Stimmen key="stimmen" stimmen={stimmen} />,
    (betreiber || kontakt) && <BetreiberUndKontakt key="betreiber" betreiber={betreiber} kontakt={kontakt} />,
  ].filter(Boolean);
  if (baender.length === 0) return null;

  return (
    <>
      {baender.map((band, i) => (
        <div key={i} className={i % 2 === 0 ? `${styles.bereich} ${styles.hell}` : styles.bereich}>{band}</div>
      ))}
      <section aria-labelledby="startseite-abschluss" className={`${styles.bereich} ${styles.abschluss} ${baender.length % 2 === 0 ? styles.hell : ""}`}>
        <h2 id="startseite-abschluss" className={styles.titel}>Bereit für den Check?</h2>
        <Link href="/check" className={`btn-start ${styles.start}`}>Jetzt starten</Link>
      </section>
    </>
  );
}
