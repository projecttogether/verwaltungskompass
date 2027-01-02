import { memo, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { teileAntwort } from "@/lib/beratung";
import { aktuellesErgebnis, type BewertungStand } from "@/lib/bewertung";
import { bewerteteBereiche } from "@/lib/reifegrad-model";
import type { schuldenVergleich } from "@/lib/kommunaldaten";
import { AntwortLink } from "./antwort-link";
import stil from "./beratung-text.module.css";

type Wert = { label: string; wert: number };

function Balken({ titel, werte, einheit }: { titel: string; werte: Wert[]; einheit: "%" | "€" }) {
  if (werte.length < 2) return null;
  const max = einheit === "%" ? 100 : Math.max(1, ...werte.map(w => w.wert));
  return (
    <figure className={stil.diagramm}>
      <figcaption>{titel}</figcaption>
      {werte.map(({ label, wert }) => (
        <div key={label}>
          <div className={stil.zeile}><span>{label}</span><strong>{wert.toLocaleString("de-DE")} {einheit}</strong></div>
          <div aria-hidden="true" className={stil.skala}><div style={{ width: `${100 * wert / max}%` }} /></div>
        </div>
      ))}
    </figure>
  );
}

function Schulden({ name }: { name: string }) {
  const [daten, setDaten] = useState<ReturnType<typeof schuldenVergleich>>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/kommunaldaten?diagramm=schulden&name=${encodeURIComponent(name)}`, { signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(d => setDaten(d))
      .catch(() => { /* Keep the answer readable when municipal data is unavailable. */ });
    return () => controller.abort();
  }, [name]);
  return daten && <Balken titel={`Schulden pro Kopf · Destatis, ${daten.stand}`} werte={daten.werte} einheit="€" />;
}

/** Memoized: a streaming reply and typing rerender the chat many times a second, finished answers must not parse again. */
export const BeratungText = memo(function BeratungText({ children, stand }: { children: string; stand: BewertungStand | null }) {
  const { text, diagramm } = teileAntwort(children);
  const score = diagramm === "[DIAGRAMM_BEREICHE]" && stand && aktuellesErgebnis(stand);
  const name = stand?.kontext.orgName;
  return (
    <div className={stil.antwort}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{
        a: ({ href, children }) => <AntwortLink href={href}>{children}</AntwortLink>,
        table: ({ children }) => (
          <div className={stil.tabelle} role="region" aria-label="Tabelle" tabIndex={0}><table>{children}</table></div>
        ),
      }}>{text}</ReactMarkdown>
      {score && <Balken titel="Aktueller Check · beantwortete Bereiche" einheit="%"
        werte={bewerteteBereiche(score).map(k => ({ label: k.label, wert: k.prozent }))} />}
      {diagramm === "[DIAGRAMM_SCHULDEN]" && name && <Schulden key={name} name={name} />}
    </div>
  );
});
