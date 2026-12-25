import type { KontoStart } from "./check";
import { ladeSitzung, type Sitzung } from "./sitzungsspeicher";

// Next.js shows the page data of the first visit again on browser Back. What the
// server sent then is older than what the tab has saved since.
const benutzt = new WeakSet<KontoStart>();

/** The first mounted start used these page data; from now on the tab state counts. */
export const merkeStart = (konto: KontoStart) => void benutzt.add(konto);

/** Where the check starts: with what the address asked for, or with the tab state. */
export function startzustand(konto: KontoStart) {
  const auftrag = benutzt.has(konto) ? { ...konto, bewertung: null, angefragt: null, neu: false, speichern: false } : konto;
  const { bewertung } = auftrag;
  let sitzung: Sitzung | null = bewertung
    ? { stand: bewertung.stand, bewertungId: bewertung.id, vorherigeId: bewertung.vorherigeId, revision: bewertung.revision }
    : auftrag.neu ? null : ladeSitzung();
  const nichtGeoeffnet = !!auftrag.angefragt && !bewertung && sitzung?.bewertungId !== auftrag.angefragt;
  if (nichtGeoeffnet) sitzung = null;
  return { auftrag, sitzung, nichtGeoeffnet };
}
