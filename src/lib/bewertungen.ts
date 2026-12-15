import { randomUUID } from "node:crypto";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { auswahl, gleicheMassnahme, MAX_AUSWAHL, passtZumKontext, type Aenderung, type Fortschritt, type Status } from "./fortschritt";
import type { Datenbank } from "./db";
import { bewertung, user } from "./db/schema";
import { ergebnis, neuerBewertungStand, leseBestehendenBewertungStand, uebersichtAusKopf, type BewertungKontext, type BewertungStand, type BewertungUebersicht } from "./bewertung";

export const MAX_BEWERTUNGEN_PRO_KONTO = 200;
/**
 * Database space one account's saved states may take, measured as stored (after
 * compression) plus the uncompressed size of the state being saved. Typical
 * assessments take well under 100 KiB; the limit only stops accounts from filling the disk.
 */
export const MAX_SPEICHER_PRO_KONTO = 20 * 1024 * 1024;

export interface GespeicherteBewertung {
  id: string;
  revision: number;
  vorherigeId: string | null;
  erstelltAm: Date;
  aktualisiertAm: Date;
  /** Null when the stored state no longer matches the current questionnaire. */
  stand: BewertungStand | null;
}

export interface BewertungListenEintrag {
  revision: number;
  id: string;
  vorherigeId: string | null;
  erstelltAm: Date;
  aktualisiertAm: Date;
  erinnerungAm: Date | null;
  uebersicht: BewertungUebersicht | null;
  status: Status[];
}

/**
 * Results name refusals instead of throwing error classes: each Next.js route bundle
 * has its own copy of this module, so `instanceof` fails for services another bundle created.
 */
export type ErstellErgebnis = { id: string; revision: number } | "zu-viele" | "voll" | "nicht-gefunden";
/** Result of a save: the new revision, or why it was refused. */
export type SpeicherErgebnis = { revision: number } | "konflikt" | "nicht-gefunden" | "voll";

function lies(stand: unknown): BewertungStand | null {
  try { return leseBestehendenBewertungStand(stand); } catch { return null; }
}

// Array length at a fixed JSON path, 0 when there is no array.
function laenge(pfad: "{nachrichten}" | "{katalog,massnahmen}") {
  const wert = sql`${bewertung.stand} #> ${sql.raw(`'${pfad}'`)}`;
  return sql<number>`case jsonb_typeof(${wert}) when 'array' then jsonb_array_length(${wert}) else 0 end`.mapWith(Number);
}

/**
 * What an overview needs from a stored state. Conversations and catalogues stay in the
 * database: an account may hold hundreds of states of up to 4 MiB each, and loading
 * them all for a list would exhaust the server's memory.
 */
export const uebersichtSpalten = {
  kopf: sql<unknown>`${bewertung.stand} - 'nachrichten' - 'katalog' - 'material'`.mapWith((wert: unknown): unknown => (typeof wert === "string" ? JSON.parse(wert) : wert)),
  nachrichten: laenge("{nachrichten}"),
  massnahmen: laenge("{katalog,massnahmen}"),
};

export function leseUebersicht(zeile: { kopf: unknown; nachrichten: number; massnahmen: number }): BewertungUebersicht | null {
  return uebersichtAusKopf(zeile.kopf, zeile);
}

const standBytes = sql<number>`pg_column_size(${bewertung.stand})`.mapWith(Number);
const fortschrittBytes = sql<number>`pg_column_size(${bewertung.fortschritt})`.mapWith(Number);
const belegterSpeicher = sql<number>`coalesce(sum(${standBytes} + ${fortschrittBytes}), 0)`.mapWith(Number);
const groesse = (daten: BewertungStand | Fortschritt[]) => Buffer.byteLength(JSON.stringify(daten));

type FortschrittErgebnis = Fortschritt[] | "nicht-gefunden" | "konflikt" | "zu-viele" | "voll";

/** Saved assessments. Every query is scoped to the owning user. */
export function erstelleBewertungen(options: { db: Datenbank; jetzt?: () => Date }) {
  const { db } = options;
  const jetzt = options.jetzt ?? (() => new Date());
  const eigene = (userId: string, id: string) => and(eq(bewertung.id, id), eq(bewertung.userId, userId));

  return {
    async liste(userId: string): Promise<BewertungListenEintrag[]> {
      const status = sql<Status[]>`jsonb_path_query_array(${bewertung.fortschritt}, '$[*].status')`
        .mapWith((wert: unknown): Status[] => typeof wert === "string" ? JSON.parse(wert) : wert as Status[]);
      const zeilen = await db.select({ id: bewertung.id, revision: bewertung.revision, vorherigeId: bewertung.vorherigeId, erinnerungAm: bewertung.erinnerungAm, erstelltAm: bewertung.erstelltAm, aktualisiertAm: bewertung.aktualisiertAm, status, ...uebersichtSpalten })
        .from(bewertung).where(eq(bewertung.userId, userId)).orderBy(desc(bewertung.aktualisiertAm));
      return zeilen.map((z) => ({ id: z.id, revision: z.revision, vorherigeId: z.vorherigeId, erinnerungAm: z.erinnerungAm, erstelltAm: z.erstelltAm, aktualisiertAm: z.aktualisiertAm, uebersicht: leseUebersicht(z), status: z.status }));
    },

    async lade(userId: string, id: string): Promise<GespeicherteBewertung | null> {
      const [z] = await db.select().from(bewertung).where(eigene(userId, id)).limit(1);
      return z ? { id: z.id, vorherigeId: z.vorherigeId, revision: z.revision, erstelltAm: z.erstelltAm, aktualisiertAm: z.aktualisiertAm, stand: lies(z.stand) } : null;
    },

    async fortschritt(userId: string, id: string, kontext?: BewertungKontext) {
      const passt = kontext && sql`${bewertung.stand} -> 'kontext' = ${JSON.stringify(kontext)}::jsonb`;
      const [z] = await db.select({ fortschritt: bewertung.fortschritt }).from(bewertung).where(and(eigene(userId, id), passt));
      if (!z) return null;
      return kontext ? z.fortschritt.filter((f) => passtZumKontext(f.massnahme, kontext)) : z.fortschritt;
    },

    /** Independent of assessment revisions: auto-save can neither overwrite notes nor conflict with them. */
    async aendereFortschritt(userId: string, id: string, eingabe: Aenderung): Promise<FortschrittErgebnis> {
      return db.transaction(async (tx): Promise<FortschrittErgebnis> => {
        await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
        const [z] = await tx.select({ stand: bewertung.stand, fortschritt: bewertung.fortschritt, fortschrittBytes })
          .from(bewertung).where(eigene(userId, id)).for("update");
        if (!z) return "nicht-gefunden";
        const liste = z.fortschritt;
        const alt = "fassung" in eingabe ? liste.find((f) => f.fassung === eingabe.fassung) : undefined;
        if ("fassung" in eingabe && !alt) return "konflikt";
        const neu = liste.filter((f) => f !== alt);
        if (!("entfernen" in eingabe)) {
          const massnahme = "massnahme" in eingabe ? eingabe.massnahme : alt!.massnahme;
          if (!alt) {
            const stand = lies(z.stand);
            if (!stand?.katalog?.massnahmen.some((m) => gleicheMassnahme(auswahl(m, stand.kontext), massnahme))
              || liste.some((f) => gleicheMassnahme(f.massnahme, massnahme))) return "konflikt";
            if (liste.length >= MAX_AUSWAHL) return "zu-viele";
          }
          neu.unshift({ massnahme, status: eingabe.status, notiz: eingabe.notiz, fassung: randomUUID(), aktualisiertAm: jetzt().toISOString() });
          const [{ belegt }] = await tx.select({ belegt: belegterSpeicher }).from(bewertung).where(eq(bewertung.userId, userId));
          if (belegt - z.fortschrittBytes + groesse(neu) > MAX_SPEICHER_PRO_KONTO) return "voll";
        }
        // Drizzle errors contain the bound values, including private notes.
        await tx.update(bewertung).set({ fortschritt: neu }).where(eigene(userId, id))
          .catch(() => { throw new Error("Fortschritt konnte nicht gespeichert werden."); });
        return neu;
      });
    },

    /** Repeats name the previous assessment. Only its context and AI choice carry over. */
    async erstelle(userId: string, basis: BewertungStand | string): Promise<ErstellErgebnis> {
      return db.transaction(async (tx): Promise<ErstellErgebnis> => {
        // Locking the member's row serializes their saves, so parallel requests cannot overshoot either limit.
        await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
        const [{ anzahl, belegt }] = await tx.select({ anzahl: count(), belegt: belegterSpeicher }).from(bewertung).where(eq(bewertung.userId, userId));
        if (anzahl >= MAX_BEWERTUNGEN_PRO_KONTO) return "zu-viele";
        let stand: BewertungStand;
        let vorherigeId: string | null = null;
        if (typeof basis === "string") {
          const [alt] = await tx.select({ stand: bewertung.stand }).from(bewertung).where(eigene(userId, basis)).for("update");
          const vorher = alt && lies(alt.stand);
          if (!vorher || !ergebnis(vorher)) return "nicht-gefunden";
          vorherigeId = basis;
          stand = { ...neuerBewertungStand(vorher.kontext), kiAnbieter: vorher.kiAnbieter ?? null };
        } else stand = basis;
        if (belegt + groesse(stand) > MAX_SPEICHER_PRO_KONTO) return "voll";
        if (vorherigeId) await tx.update(bewertung).set({ erinnerungAm: null }).where(eigene(userId, vorherigeId));
        const id = randomUUID();
        const zeitpunkt = jetzt();
        await tx.insert(bewertung).values({ id, userId, vorherigeId, stand, revision: 1, erstelltAm: zeitpunkt, aktualisiertAm: zeitpunkt });
        return { id, revision: 1 };
      });
    },

    /**
     * Saves only if the stored revision still equals `revision`, so a tab with an
     * older copy cannot overwrite changes made elsewhere.
     */
    async aktualisiere(userId: string, id: string, stand: BewertungStand, revision: number): Promise<SpeicherErgebnis> {
      const bytes = groesse(stand);
      return db.transaction(async (tx): Promise<SpeicherErgebnis> => {
        await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
        const [vorhanden] = await tx.select({ revision: bewertung.revision, standBytes }).from(bewertung).where(eigene(userId, id)).limit(1);
        if (!vorhanden) return "nicht-gefunden";
        if (vorhanden.revision !== revision) return "konflikt";
        const [{ belegt }] = await tx.select({ belegt: belegterSpeicher }).from(bewertung).where(eq(bewertung.userId, userId));
        if (belegt - vorhanden.standBytes + bytes > MAX_SPEICHER_PRO_KONTO) return "voll";
        const [neu] = await tx.update(bewertung)
          .set({ stand, revision: sql`${bewertung.revision} + 1`, aktualisiertAm: jetzt() })
          .where(and(eigene(userId, id), eq(bewertung.revision, revision)))
          .returning({ revision: bewertung.revision });
        // An admin may have deleted it in the meantime; admin deletions do not take the lock.
        return neu ? { revision: neu.revision } : "nicht-gefunden";
      });
    },

    async loesche(userId: string, id: string): Promise<boolean> {
      const geloescht = await db.delete(bewertung).where(eigene(userId, id)).returning({ id: bewertung.id });
      return geloescht.length > 0;
    },
  };
}

export type Bewertungen = ReturnType<typeof erstelleBewertungen>;
