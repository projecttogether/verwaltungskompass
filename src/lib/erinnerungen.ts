import { and, eq, isNull, lte } from "drizzle-orm";
import type { Datenbank } from "./db";
import { bewertung, mitglied, user } from "./db/schema";
import { erinnerungsMail, type MailVersand } from "./mail";

function termin(start: Date, monate: 3 | 6) {
  const datum = new Date(start);
  datum.setUTCMonth(start.getUTCMonth() + monate + 1, 0);
  datum.setUTCDate(Math.min(start.getUTCDate(), datum.getUTCDate()));
  return datum;
}

export function erstelleErinnerungen({ db, mail, baseURL, jetzt = () => new Date() }: {
  db: Datenbank; mail: MailVersand; baseURL: string; jetzt?: () => Date;
}) {
  return {
    async setze(userId: string, id: string, monate: 3 | 6 | null) {
      const erinnerungAm = monate && termin(jetzt(), monate);
      const [zeile] = await db.update(bewertung).set({ erinnerungAm })
        .where(and(eq(bewertung.userId, userId), eq(bewertung.id, id)))
        .returning({ erinnerungAm: bewertung.erinnerungAm });
      return zeile;
    },

    async sendeFaellige() {
      const faellig = lte(bewertung.erinnerungAm, jetzt());
      const liste = await db.select({ id: bewertung.id, userId: bewertung.userId }).from(bewertung).where(faellig);
      for (const { id, userId } of liste) {
        try {
          await db.transaction(async tx => {
            // Recheck the date under the row lock. A concurrent worker, cancellation
            // or repeat may have cleared it already. Failed sends roll back for retry.
            const [reserviert] = await tx.update(bewertung).set({ erinnerungAm: null })
              .where(and(eq(bewertung.id, id), eq(bewertung.userId, userId), faellig)).returning({ id: bewertung.id });
            if (!reserviert) return;
            const [konto] = await tx.select({ email: user.email }).from(user)
              .leftJoin(mitglied, eq(mitglied.userId, user.id))
              .where(and(eq(user.id, userId), isNull(mitglied.loeschungBeantragtAm)));
            if (konto) await mail.sende(erinnerungsMail(konto.email, baseURL));
          });
        } catch {
          console.error("Erinnerung konnte nicht versendet werden. Erneuter Versuch beim nächsten Durchlauf.");
        }
      }
    },
  };
}
