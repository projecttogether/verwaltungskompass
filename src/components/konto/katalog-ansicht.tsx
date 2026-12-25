import { KatalogQuellen } from "@/components/katalog-quellen";
import { Pruefhinweise } from "@/components/pruefhinweise";
import { gruppiereKatalog, mitHinweisen, type Katalog } from "@/lib/massnahmenkatalog";
import { HINWEIS_FUSSNOTE } from "@/lib/pruefhinweise";
import * as stil from "./stil";

/** Measures of a catalogue, read only. */
export function KatalogAnsicht({ katalog }: { katalog: Katalog }) {
  return <>
    {mitHinweisen(katalog) && <p style={stil.klein}>{HINWEIS_FUSSNOTE}</p>}
    {gruppiereKatalog(katalog).map(g => g.massnahmen.map((m, i) => (
    <article key={`${g.id}-${i}`} style={{ ...stil.karte, marginBlock: 12 }}>
      <h3><strong>{m.titel}</strong> · {m.bereich}</h3>
      <p style={stil.klein}>{g.label} · Aufwand {m.aufwand}{m.fixiert && " · fixiert"}</p>
      <p>{m.beschreibung}</p>
      {m.verantwortung === "fremd" && <p>Entscheidung durch {m.wer} · Eigener Beitrag · {m.eigener_beitrag}</p>}
      <Pruefhinweise hinweise={m.hinweise} />
      {m.quellen?.length ? <div style={{ background: "white", padding: 8, borderRadius: 6, marginTop: 10 }}><KatalogQuellen quellen={m.quellen} /></div> : null}
    </article>
  )))}
  </>;
}
