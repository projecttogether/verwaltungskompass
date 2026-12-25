import { randomUUID } from "node:crypto";
import { and, desc, eq, exists, gt, ne, sql } from "drizzle-orm";
import type { Datenbank } from "./db";
import { anonymeGruppe, bewertung, einladung, freigabe, mitglied, organisation, user, zugehoerigkeit } from "./db/schema";
import { leseBestehendenBewertungStand } from "./bewertung";
import { werteAnonymAus, type Wert } from "./anonyme-auswertung";
import { beitragsErgebnis, type OrgAktion, type Beitrag } from "./organisation";
import { TEILE } from "./reifegrad-model";
import { einladungsMail, type MailVersand } from "./mail";

const gruppe = { id: organisation.id, name: organisation.name, modus: organisation.modus };
const ungueltig = "Die Einladung ist abgelaufen, wurde bereits verwendet oder gehört zu einer anderen E-Mail-Adresse.";
const geaendert = "Die Sichtbarkeit wurde inzwischen geändert. Bitte laden Sie die Seite neu und prüfen Sie sie.";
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

  /** The only query over anonymous contributions. Stores new groups before their means are shown. */
  async function anonymeWerte(userId: string, id: string): Promise<Wert[] | null> {
    return db.transaction(async tx => {
      const [org] = await tx.select({ id: organisation.id }).from(organisation)
        .where(and(leitung(userId, id), eq(organisation.modus, "anonym"))).for("update");
      if (!org) return null;
      const beitraege = await tx.select({ bewertungId: freigabe.bewertungId, stand: freigabe.stand }).from(freigabe)
        .innerJoin(bewertung, eq(bewertung.id, freigabe.bewertungId))
        .where(and(eq(freigabe.orgId, id), ne(freigabe.userId, userId)))
        .orderBy(freigabe.geteiltAm, freigabe.userId).for("key share", { of: bewertung });
      const bisher = await tx.select().from(anonymeGruppe).where(eq(anonymeGruppe.orgId, id));
      const { werte, neu } = werteAnonymAus(beitraege, bisher, randomUUID);
      if (neu.length) {
        await tx.insert(anonymeGruppe).values(neu.map(z => ({ ...z, orgId: id }))).onConflictDoUpdate({
          target: [anonymeGruppe.orgId, anonymeGruppe.bewertungId, anonymeGruppe.kategorie],
          set: { gruppe: sql`excluded.gruppe`, anzahl: sql`excluded.anzahl` },
        });
      }
      return werte;
    });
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
          const [ticket] = await tx.select({ id: organisation.id, modus: organisation.modus }).from(einladung)
            .innerJoin(organisation, eq(einladung.orgId, organisation.id)).where(eingeladen(person.email, a.einladung)).for("update");
          if (!ticket) return { fehler: ungueltig };
          if (ticket.modus !== a.modus) return { fehler: geaendert };
          await tx.delete(einladung).where(eq(einladung.id, a.einladung));
          await tx.insert(zugehoerigkeit).values({ orgId: ticket.id, userId }).onConflictDoNothing();
          return { id: ticket.id };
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
      if (a.aktion === "namentlichWerden") {
        return db.transaction(async tx => {
          // Shares hold this row while they check the mode, so none can slip in as anonymous afterwards.
          const [org] = await tx.update(organisation).set({ modus: "namentlich" })
            .where(and(leitung(userId, id), eq(organisation.modus, "anonym"))).returning({ id: organisation.id });
          if (!org) return { fehler: verweigert };
          const alte = await tx.delete(freigabe).where(eq(freigabe.orgId, id)).returning({ bewertungId: freigabe.bewertungId });
          // Mark them all as used anonymously, so that none of them can be named later.
          if (alte.length) {
            await tx.insert(anonymeGruppe).values(alte.map(f => ({ ...f, orgId: id, kategorie: TEILE[0].kategorie, gruppe: null, anzahl: 0 }))).onConflictDoNothing();
          }
          return org;
        });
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
        const [org] = await tx.select({ ...gruppe, adminId: organisation.adminId }).from(organisation).where(eq(organisation.id, id)).for("share");
        const [dabei] = await tx.select({ id: zugehoerigkeit.orgId }).from(zugehoerigkeit).where(eigene(userId, id)).for("update");
        if (!org || !dabei) return { fehler: verweigert };
        if (org.modus !== a.modus) return { fehler: geaendert };
        const anonym = org.modus === "anonym";
        // The admin knows their own answers and could subtract them from an average.
        if (anonym && org.adminId === userId) return { fehler: "Als Organisationsleitung können Sie nicht anonym beitragen. Mit Ihren eigenen Antworten ließen sich Rückschlüsse auf andere ziehen." };
        const [quelle] = await tx.select({ stand: bewertung.stand }).from(bewertung)
          .where(and(eq(bewertung.id, a.bewertung), eq(bewertung.userId, userId), eq(bewertung.revision, a.revision))).for("share");
        if (!quelle) return { fehler: "Bewertung nicht gefunden oder inzwischen geändert. Bitte laden Sie die Seite neu." };
        const b = leseBestehendenBewertungStand(quelle.stand);
        const stand: Beitrag = { ebene: b.kontext.ebene, fragebogenVersion: b.fragebogenVersion, antworten: b.antworten };
        if (!beitragsErgebnis(stand)?.beantworteteFragen) return { fehler: "Bitte wählen Sie eine Bewertung mit Antworten aus der aktuellen Fragebogenfassung." };
        // Known answers can be subtracted from an average, and two averages from each other. An
        // assessment is therefore either named or part of one anonymous organisation.
        const [andere] = await tx.select({ id: freigabe.orgId }).from(freigabe).innerJoin(organisation, eq(organisation.id, freigabe.orgId))
          .where(and(eq(freigabe.bewertungId, a.bewertung), ne(freigabe.orgId, id), anonym ? undefined : eq(organisation.modus, "anonym"))).limit(1);
        const [gemittelt] = await tx.select({ id: anonymeGruppe.orgId }).from(anonymeGruppe)
          .where(and(eq(anonymeGruppe.bewertungId, a.bewertung), anonym ? ne(anonymeGruppe.orgId, id) : undefined)).limit(1);
        if (andere || gemittelt) return { fehler: `Diese Bewertung wurde bereits ${anonym ? "für eine andere Organisation" : "anonym"} freigegeben. Bitte wählen Sie zum Schutz der anderen Mitglieder eine andere Bewertung oder starten Sie eine neue.` };
        if (anonym) {
          const [vorhanden] = await tx.select({ id: freigabe.bewertungId }).from(freigabe).where(meine);
          if (vorhanden) return { fehler: "Bitte ziehen Sie zuerst Ihren bisherigen Beitrag zurück." };
          // The answers may have changed since they were averaged. Never publish the old group again.
          await tx.update(anonymeGruppe).set({ gruppe: null }).where(and(eq(anonymeGruppe.orgId, id), eq(anonymeGruppe.bewertungId, a.bewertung)));
        }
        const [neu] = await tx.insert(freigabe).values({
          orgId: id, userId, bewertungId: a.bewertung, geteiltAm: jetzt(), stand,
          katalog: anonym ? null : b.katalog,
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
      if (org.modus === "anonym") return { ...basis, werte: await anonymeWerte(userId, id), freigaben: [] };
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
