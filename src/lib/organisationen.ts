import { randomUUID } from "node:crypto";
import { and, desc, eq, exists, gt, ne, sql } from "drizzle-orm";
import type { Datenbank } from "./db";
import { bewertung, einladung, freigabe, mitglied, organisation, user, zugehoerigkeit } from "./db/schema";
import { leseBestehendenBewertungStand } from "./bewertung";
import { beitragsErgebnis, mittelwerte, type OrgAktion, type Beitrag } from "./organisation";
import { einladungsMail, type MailVersand } from "./mail";

const gruppe = { id: organisation.id, name: organisation.name, modus: organisation.modus };
const ungueltig = "Die Einladung ist abgelaufen, wurde bereits verwendet oder gehört zu einer anderen E-Mail-Adresse.";
const verweigert = "Organisation oder Freigabe nicht gefunden.";

export function erstelleOrganisationen({ db, mail, baseURL, jetzt = () => new Date() }: {
  db: Datenbank; mail: MailVersand; baseURL: string; jetzt?: () => Date;
}) {
  const eigene = (userId: string, id: string) => and(eq(zugehoerigkeit.userId, userId), eq(zugehoerigkeit.orgId, id));
  const leitung = (userId: string, id: string) => and(eq(organisation.id, id), eq(organisation.adminId, userId));
  const eingeladen = (email: string, id: string) => and(eq(einladung.id, id), eq(einladung.email, email.toLowerCase()), gt(einladung.gueltigBis, jetzt()));

  async function liste(userId: string) {
    return db.select({ ...gruppe, admin: sql<boolean>`${organisation.adminId} = ${userId}` })
      .from(organisation).innerJoin(zugehoerigkeit, eq(organisation.id, zugehoerigkeit.orgId))
      .where(eq(zugehoerigkeit.userId, userId)).orderBy(organisation.name);
  }

  return {
    liste,
    async einladung(email: string, id: string) {
      const [org] = await db.select(gruppe).from(einladung).innerJoin(organisation, eq(einladung.orgId, organisation.id))
        .where(eingeladen(email, id));
      return org;
    },

    async ausfuehren(person: { id: string; email: string }, a: OrgAktion): Promise<{ id: string } | { fehler: string }> {
      const userId = person.id;
      if (a.aktion === "erstellen") {
        const id = randomUUID();
        await db.transaction(async tx => {
          await tx.insert(organisation).values({ id, name: a.name, modus: a.modus, adminId: userId });
          await tx.insert(zugehoerigkeit).values({ orgId: id, userId });
        });
        return { id };
      }
      if (a.aktion === "beitreten") {
        return db.transaction(async tx => {
          // The link is single-use, and only the account with the invited address can consume it.
          const [ticket] = await tx.delete(einladung).where(eingeladen(person.email, a.einladung)).returning({ id: einladung.orgId });
          if (!ticket) return { fehler: ungueltig };
          await tx.insert(zugehoerigkeit).values({ orgId: ticket.id, userId }).onConflictDoNothing();
          return ticket;
        });
      }
      const id = a.id;
      if (a.aktion === "einladen") {
        const [org] = await db.select(gruppe).from(organisation).where(leitung(userId, id));
        if (!org) return { fehler: verweigert };
        const ticket = { id: randomUUID(), gueltigBis: new Date(jetzt().getTime() + 7 * 86400_000) };
        await db.insert(einladung).values({ ...ticket, orgId: id, email: a.email })
          .onConflictDoUpdate({ target: [einladung.orgId, einladung.email], set: ticket });
        try {
          await mail.sende(einladungsMail(a.email, baseURL, ticket.id, org.modus));
        } catch {
          await db.delete(einladung).where(eq(einladung.id, ticket.id));
          return { fehler: "Die Einladung konnte nicht gesendet werden." };
        }
        return { id };
      }
      if (a.aktion === "aufloesen") {
        const [org] = await db.delete(organisation).where(leitung(userId, id)).returning({ id: organisation.id });
        return org ?? { fehler: verweigert };
      }
      if (a.aktion === "austreten") {
        const fremde = db.select({ id: organisation.id }).from(organisation).where(and(eq(organisation.id, id), ne(organisation.adminId, userId)));
        const [abgang] = await db.delete(zugehoerigkeit).where(and(eigene(userId, id), exists(fremde)))
          .returning({ id: zugehoerigkeit.orgId });
        return abgang ?? { fehler: verweigert };
      }
      const meine = and(eq(freigabe.orgId, id), eq(freigabe.userId, userId));
      if (a.aktion === "zurueckziehen") {
        const [alt] = await db.delete(freigabe).where(and(meine, eq(freigabe.bewertungId, a.bewertung))).returning({ id: freigabe.orgId });
        return alt ?? { fehler: verweigert };
      }
      return db.transaction(async tx => {
        // Serialize competing anonymous shares and account deletion, even after the session check.
        await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
        const [konto] = await tx.select({ loeschung: mitglied.loeschungBeantragtAm }).from(mitglied).where(eq(mitglied.userId, userId));
        if (konto?.loeschung) return { fehler: verweigert };
        const [org] = await tx.select(gruppe).from(zugehoerigkeit).innerJoin(organisation, eq(organisation.id, zugehoerigkeit.orgId))
          .where(eigene(userId, id)).for("update", { of: zugehoerigkeit });
        if (!org || org.modus !== a.modus) return { fehler: verweigert };
        const [quelle] = await tx.select({ stand: bewertung.stand }).from(bewertung)
          .where(and(eq(bewertung.id, a.bewertung), eq(bewertung.userId, userId), eq(bewertung.revision, a.revision))).for("share");
        if (!quelle) return { fehler: "Bewertung nicht gefunden oder inzwischen geändert. Bitte laden Sie die Seite neu." };
        const b = leseBestehendenBewertungStand(quelle.stand);
        const stand: Beitrag = { ebene: b.kontext.ebene, fragebogenVersion: b.fragebogenVersion, antworten: b.antworten };
        if (!beitragsErgebnis(stand)?.beantworteteFragen) return { fehler: "Bitte wählen Sie eine Bewertung mit Antworten aus der aktuellen Fragebogenfassung." };
        if (org.modus === "anonym") {
          const [vorhanden] = await tx.select({ id: freigabe.bewertungId }).from(freigabe).where(meine);
          if (vorhanden) return { fehler: "Bitte ziehen Sie zuerst Ihren bisherigen Beitrag zurück." };
        }
        const [neu] = await tx.insert(freigabe).values({
          orgId: id, userId, bewertungId: a.bewertung, geteiltAm: jetzt(), stand,
          katalog: org.modus === "namentlich" ? b.katalog : null,
        }).onConflictDoNothing().returning({ id: freigabe.orgId });
        return neu ?? { fehler: "Diese Bewertung ist schon freigegeben." };
      });
    },

    async ansicht(userId: string, id: string) {
      const org = (await liste(userId)).find(o => o.id === id);
      if (!org) return null;
      const eigeneFreigaben = await db.select({ id: freigabe.bewertungId, geteiltAm: freigabe.geteiltAm }).from(freigabe)
        .where(and(eq(freigabe.orgId, id), eq(freigabe.userId, userId)));
      const basis = { org, eigeneFreigaben };
      if (!org.admin) return { ...basis, werte: null, freigaben: [] };
      if (org.modus === "anonym") {
        const zeilen = await db.select({ stand: freigabe.stand }).from(freigabe)
          .innerJoin(organisation, eq(organisation.id, freigabe.orgId)).where(leitung(userId, id))
          .orderBy(freigabe.geteiltAm, freigabe.userId);
        return { ...basis, werte: mittelwerte(zeilen.map(z => z.stand)), freigaben: [] };
      }
      const freigaben = await db.select({ id: freigabe.bewertungId, email: user.email, geteiltAm: freigabe.geteiltAm, stand: freigabe.stand })
        .from(freigabe).innerJoin(organisation, eq(organisation.id, freigabe.orgId)).innerJoin(user, eq(user.id, freigabe.userId))
        .where(and(leitung(userId, id), eq(organisation.modus, "namentlich"))).orderBy(desc(freigabe.geteiltAm));
      return { ...basis, werte: null, freigaben };
    },

    async freigabe(userId: string, id: string, bewertungId: string) {
      const [teil] = await db.select({ email: user.email, geteiltAm: freigabe.geteiltAm, stand: freigabe.stand, katalog: freigabe.katalog })
        .from(freigabe).innerJoin(organisation, eq(organisation.id, freigabe.orgId)).innerJoin(user, eq(user.id, freigabe.userId))
        .where(and(leitung(userId, id), eq(organisation.modus, "namentlich"), eq(freigabe.bewertungId, bewertungId)));
      return teil;
    },
  };
}
