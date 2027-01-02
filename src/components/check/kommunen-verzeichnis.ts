import { useEffect, useSyncExternalStore } from "react";
import { anzeigeText, kurzAnzeige, nameAnzeige, type Kommune } from "@/lib/kommunen";

// The list of all municipalities is larger than the rest of a page's code, so it loads
// after the page is usable. Until then, and when loading fails, there are no suggestions and
// names stay as entered.

const normalize = (s: string) => s.toLowerCase().replace(/,\s*/g, " ").trim();

// Kurzformen, die zwei Gemeinden eines Kreises teilen, etwa "Garding, Stadt" und "Garding, Kirchspiel".
const kreisUndKurz = (k: Kommune) => `${k.kreis}|${kurzAnzeige(k)}`;

function erstelleVerzeichnis(kommunen: Kommune[]) {
  const nachAnzeigetext = new Map(kommunen.map((k) => [anzeigeText(k), k]));
  const suchnamen = kommunen.map((k) => normalize(k.name));
  const gesehen = new Set<string>();
  const doppelt = new Set<string>();
  for (const schluessel of kommunen.map(kreisUndKurz)) (gesehen.has(schluessel) ? doppelt : gesehen).add(schluessel);

  return {
    kennt: (text: string) => nachAnzeigetext.has(text),
    suche(query: string, max = 8): Kommune[] {
      const q = normalize(query);
      const treffer: Kommune[] = [];
      if (q.length < 2) return treffer;
      for (let i = 0; i < kommunen.length && treffer.length < max; i++) if (suchnamen[i].includes(q)) treffer.push(kommunen[i]);
      return treffer;
    },
    /**
     * Name für schmale Seitenköpfe: eine Gemeinde aus dem Verzeichnis gekürzt, außer die Kurzform
     * wäre im selben Kreis doppelt; Freitext so, wie er eingegeben wurde.
     */
    kurzName(text: string): string {
      const kommune = nachAnzeigetext.get(text.trim());
      if (!kommune) return text.trim();
      return doppelt.has(kreisUndKurz(kommune)) ? nameAnzeige(kommune) : kurzAnzeige(kommune);
    },
  };
}

export type Verzeichnis = ReturnType<typeof erstelleVerzeichnis>;

let verzeichnis: Verzeichnis | null = null;
let laedt: Promise<Verzeichnis | null> | undefined;
const hoerer = new Set<() => void>();

/** Null when the list cannot be loaded; the next call tries again. */
export function ladeVerzeichnis(): Promise<Verzeichnis | null> {
  laedt ??= import("@/data/kommunen.json").then(({ default: kommunen }) => {
    verzeichnis = erstelleVerzeichnis(kommunen as Kommune[]);
    hoerer.forEach((melde) => melde());
    return verzeichnis;
  }).catch(() => {
    laedt = undefined;
    return null;
  });
  return laedt;
}

const abonniere = (melde: () => void) => {
  hoerer.add(melde);
  return () => void hoerer.delete(melde);
};

/** Loads the list after the first render. Null until it is there. */
export function useVerzeichnis(): Verzeichnis | null {
  useEffect(() => void ladeVerzeichnis(), []);
  return useSyncExternalStore(abonniere, () => verzeichnis, () => null);
}
