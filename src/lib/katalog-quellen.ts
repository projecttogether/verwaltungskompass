import { z } from "zod";

// The same constraints apply to operator files, search hits and restored assessments.
// Only link to HTTPS sites with a domain name. Never fetch a supplied URL to check it.
export const oeffentlicheUrl = z.string().max(1000).regex(/^https:\/\/[^/]/).regex(/^[^\\\s\p{Cc}\p{Cf}<>"`]+$/u)
  .refine((wert) => {
    try {
      const url = new URL(wert);
      return !url.username && !url.password && !url.port && z.regexes.domain.test(url.hostname)
        && !/\.(localhost|local|internal)$/.test(url.hostname);
    } catch {
      return false;
    }
  });
export const pruefdatum = z.iso.date().refine((d) => d >= "0001-01-01" && d <= new Date().toISOString().slice(0, 10));
const quelle = z.strictObject({
  art: z.enum(["Projekt", "Programm", "Förderung", "Partner", "Web"]),
  titel: z.string().trim().min(1).max(200).regex(/^[^\p{Cc}\p{Cf}<>]+$/u),
  url: oeffentlicheUrl,
  datum: pruefdatum,
});

export type KatalogQuelle = z.output<typeof quelle>;
export const kuratierteQuellen = z.array(quelle.extend({ art: quelle.shape.art.exclude(["Web"]) })).max(100)
  .refine((liste) => new Set(liste.map((q) => q.url)).size === liste.length);
export const massnahmenQuellen = z.array(quelle).max(3);

/** Search metadata comes from the current provider response, never from model text. */
export function webQuellen(treffer: ReadonlyMap<string, string | null>): KatalogQuelle[] {
  const datum = new Date().toISOString().slice(0, 10);
  const quellen: KatalogQuelle[] = [];
  for (const [url, titel] of treffer) {
    const ergebnis = quelle.safeParse({ art: "Web", url, titel: titel || URL.parse(url)?.hostname, datum });
    if (ergebnis.success) quellen.push(ergebnis.data);
  }
  return quellen;
}

/** Only the model's selection is used. Operator entries come first, also on duplicate URLs. */
export function waehleQuellen(auswahl: unknown, verfuegbar: KatalogQuelle[]): KatalogQuelle[] {
  if (!Array.isArray(auswahl)) return [];
  const urls = new Set(auswahl);
  return verfuegbar.filter((q) => urls.delete(q.url)).slice(0, 3);
}

/** Without sources there are no lines, and the views leave out the sources heading too. */
export function quellenZeilen(quellen?: KatalogQuelle[]): { text: string; url?: string }[] {
  return (quellen ?? []).map(({ art, titel, url, datum }) => {
    const tag = datum.split("-").reverse().join(".");
    const stand = art === "Web" ? `abgerufen am ${tag}` : `Stand ${tag}`;
    return { text: `${art} · ${titel} (${stand})`, url: new URL(url).href };
  });
}
