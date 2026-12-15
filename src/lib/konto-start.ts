import { fehlendeKontoEinstellungen, leseKontoEinstellungen, type KontoEinstellungen } from "./konto-config";
import { getKontoDienste } from "./konto-dienste";
import { migriereDatenbank, verbindeDatenbank } from "./db";
import { einwilligungsFassung } from "./inhalte";

const BEREINIGUNG_MS = 6 * 60 * 60 * 1000;
// Next.js serves no request until instrumentation finishes, so a slow or unreachable
// database must never hold up the assessment for longer than this.
const MAX_STARTWARTEZEIT_MS = 15_000;

async function migriere(datenbankUrl: string): Promise<boolean> {
  const db = verbindeDatenbank(datenbankUrl);
  try {
    await migriereDatenbank(db);
    console.info("Datenbankmigrationen angewendet.");
    return true;
  } catch (error) {
    // The assessment keeps working; account routes fail until the database is reachable.
    console.error("Datenbankmigration fehlgeschlagen:", error);
    return false;
  } finally {
    await db.$client.end().catch(() => {});
  }
}

/** Without KONTO_SITZUNG_IP_UA, sessions from before (or from when it was set) lose these fields once at start. */
async function entferneGeraetedaten() {
  try {
    const anzahl = await getKontoDienste()?.konten.entferneSitzungsGeraetedaten();
    if (anzahl) console.info(`IP-Adresse und Browserkennung aus ${anzahl} Sitzung(en) entfernt.`);
  } catch (error) {
    console.error("Sitzungsdaten nicht bereinigt:", error);
  }
}

function planeBereinigung() {
  const bereinige = async () => {
    try {
      const anzahl = await getKontoDienste()?.konten.bereinige();
      if (anzahl) console.info(`${anzahl} Konto/Konten nach Ablauf der Wiederherstellungsfrist gelöscht.`);
    } catch (error) {
      console.error("Kontobereinigung fehlgeschlagen:", error);
    }
    try {
      await getKontoDienste()?.erinnerungen.sendeFaellige();
    } catch {
      console.error("Erinnerungen konnten nicht abgerufen werden.");
    }
  };
  void bereinige();
  setInterval(bereinige, BEREINIGUNG_MS).unref();
}

/** Logs whether sign-in asks for consent, and to which text version. */
export function meldeEinwilligung(einstellungen: Pick<KontoEinstellungen, "einwilligung">) {
  if (!einstellungen.einwilligung) return;
  const fassung = einwilligungsFassung();
  if (fassung) console.info(`Anmeldung mit Einwilligung, Fassung ${fassung}.`);
  else console.warn("KONTO_EINWILLIGUNG ist gesetzt, aber datenschutz.md und nutzungsbedingungen.md fehlen: Anmeldungen werden abgelehnt.");
}

export async function starteKontoDienste() {
  const einstellungen = leseKontoEinstellungen();
  if (!einstellungen) {
    const fehlend = fehlendeKontoEinstellungen();
    // Only warn when a database is configured, i.e. accounts were meant to be on.
    if (!fehlend.includes("DATABASE_URL")) console.warn(`Konten deaktiviert. Fehlende Einstellungen: ${fehlend.join(", ")}`);
    return;
  }
  meldeEinwilligung(einstellungen);
  // Retries in the background until the database is reachable, then schedules cleanup.
  const migration = (async () => {
    for (let versuch = 0; ; versuch++) {
      if (await migriere(einstellungen.datenbankUrl)) {
        if (!einstellungen.sitzungIpUa) void entferneGeraetedaten();
        planeBereinigung();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(60_000, 5_000 * 2 ** versuch)).unref());
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const zeitAbgelaufen = new Promise<"zeit">((resolve) => { timer = setTimeout(() => resolve("zeit"), MAX_STARTWARTEZEIT_MS); });
  if (await Promise.race([migration, zeitAbgelaufen]) === "zeit") {
    console.error("Datenbankmigration nach 15 Sekunden nicht abgeschlossen; der Server startet ohne sie und migriert im Hintergrund weiter.");
  }
  clearTimeout(timer);
}
