import { between, sql } from "drizzle-orm";
import type { Datenbank } from "./db";
import { nutzung } from "./db/schema";
import { AKTIONEN, DAUER, SEITEN, type Ereignis } from "./nutzung";
import { FRAGEN } from "./reifegrad-model";

const fragen = Object.fromEntries(FRAGEN.map(({ nummer }) => [`frage:${nummer}`, `Frage ${nummer} beantwortet`]));
const ereignisse = { ...SEITEN, ...AKTIONEN, ...fragen, ...DAUER };
export function bekannt(wert: unknown): wert is Ereignis {
  return typeof wert === "string" && Object.hasOwn(ereignisse, wert);
}

const datum = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

export async function zaehleNutzung(db: Datenbank, jetzt: Date, ereignis: Ereignis, angemeldet: boolean) {
  await db.insert(nutzung).values({ tag: datum.format(jetzt), ereignis, angemeldet, anzahl: 1 })
    .onConflictDoUpdate({
      target: [nutzung.tag, nutzung.ereignis, nutzung.angemeldet],
      set: { anzahl: sql`${nutzung.anzahl} + 1` },
    });
}

const schritte = {
  start: AKTIONEN.start, kontext: AKTIONEN.kontext, ...fragen,
  ergebnis: "Auswertung angezeigt", beratung: AKTIONEN.beratung, katalog: AKTIONEN.katalog,
  export: AKTIONEN.export, anmeldung: AKTIONEN.anmeldung,
};
export const KENNZAHLEN = { seiten: "Alle Seitenaufrufe", ...schritte, ...SEITEN, ...DAUER };

function zeile(name: string) {
  return { name, anonym: 0, angemeldet: 0, gesamt: 0 };
}
export type Nutzungszeile = ReturnType<typeof zeile>;

/** Calendar arithmetic on the Berlin date avoids 23/25-hour days at DST changes. */
export async function leseNutzung(db: Datenbank, jetzt: Date, auswahl?: string) {
  const heute = datum.format(jetzt);
  const tage = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(heute) - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const kennzahl = typeof auswahl === "string" && Object.hasOwn(KENNZAHLEN, auswahl) ? auswahl : "seiten";
  const verlauf = new Map(tage.map((tag) => [tag, zeile(tag)]));
  const summen = new Map(Object.entries(KENNZAHLEN).map(([id, name]) => [id, zeile(name)]));
  const daten = await db.select().from(nutzung).where(between(nutzung.tag, tage[0], heute));
  for (const { tag, ereignis, angemeldet, anzahl } of daten) {
    if (!bekannt(ereignis)) continue;
    function addiere(z: Nutzungszeile) {
      z[angemeldet ? "angemeldet" : "anonym"] += anzahl;
      z.gesamt += anzahl;
    }
    const gruppe = Object.hasOwn(SEITEN, ereignis) ? "seiten" : Object.hasOwn(DAUER, ereignis) ? "ergebnis" : null;
    addiere(summen.get(ereignis)!);
    if (gruppe) addiere(summen.get(gruppe)!);
    if (kennzahl === ereignis || kennzahl === gruppe) addiere(verlauf.get(tag)!);
  }
  const zeilen = (gruppe: Record<string, string>) => Object.keys(gruppe).map((id) => summen.get(id)!);
  return {
    kennzahl, verlauf: [...verlauf.values()], schritte: zeilen(schritte), seiten: zeilen(SEITEN), dauer: zeilen(DAUER),
    aufrufe: summen.get("seiten")!, starts: summen.get("start")!.gesamt, auswertungen: summen.get("ergebnis")!.gesamt,
  };
}
