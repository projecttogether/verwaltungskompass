import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, exists, gt, inArray, isNotNull, isNull, lte, ne, notExists, or, sql } from "drizzle-orm";
import type { Datenbank } from "./db";
import { anonymeGruppe, bewertung, einheit, einladung, freigabe, mitglied, organisation, user, zugehoerigkeit } from "./db/schema";
import { leseBestehendenBewertungStand } from "./bewertung";
import { MAX_SPEICHER_PRO_KONTO } from "./bewertungen";
import { ALTE_GRUPPE, werteAnonymAus, type AnonymeWerte } from "./anonyme-auswertung";
import { anonymerBericht, namentlicherBericht, type Bericht, type BerichtAuswahl } from "./bericht";
import { berechneBeteiligung, erreichteStufen } from "./beteiligung";
import { beitragsErgebnis, eindeutigeNamen, ERINNERUNG_TAGE, LINK_TAGE, vorgabenText, type OrgAktion, type Beitrag, type Modus, type OrgKontext } from "./organisation";
import { einladungsMail, organisationsErinnerungMail, type MailVersand } from "./mail";

const gruppe = { id: organisation.id, name: organisation.name, modus: organisation.modus };
const ungueltig = "Die Einladung ist abgelaufen, wurde bereits verwendet oder gehört zu einer anderen E-Mail-Adresse.";
const geaendert = "Die Sichtbarkeit wurde inzwischen geändert. Bitte laden Sie die Seite neu und prüfen Sie sie.";
const neueBewertung = (wofuer: string) => `Diese Bewertung wurde bereits ${wofuer} freigegeben. Bitte starten Sie zum Schutz der anderen Mitglieder eine neue Bewertung.`;
const freigabenVoll = "Ihr Speicherplatz für freigegebene Kataloge ist voll. Bitte ziehen Sie eine ältere Freigabe zurück.";
const MAX_EINHEITEN = 200;
const verweigert = "Organisation oder Freigabe nicht gefunden.";

export function erstelleOrganisationen({ db, mail, baseURL, jetzt = () => new Date(), imHintergrund = () => {} }: {
  db: Datenbank; mail: MailVersand; baseURL: string; jetzt?: () => Date;
  /** Receives work that goes on after the answer; tests wait for it. */
  imHintergrund?: (arbeit: Promise<void>) => void;
}) {
  const eigene = (userId: string, id: string) => and(eq(zugehoerigkeit.userId, userId), eq(zugehoerigkeit.orgId, id));
  const leitung = (userId: string, id: string) => and(eq(organisation.id, id), eq(organisation.adminId, userId));
  const eingeladen = (email: string, id: string) => and(eq(einladung.id, id), eq(einladung.email, email.toLowerCase()), gt(einladung.gueltigBis, jetzt()));

  const offenerLink = (link: string) => and(eq(einheit.link, link), gt(einheit.linkBis, jetzt()));

  const alleEinheiten = (id: string) => db
    .select({ id: einheit.id, name: einheit.name, personen: einheit.personen, link: einheit.link, linkBis: einheit.linkBis, entfernt: einheit.entfernt })
    .from(einheit).where(eq(einheit.orgId, id)).orderBy(asc(einheit.name), asc(einheit.id));

  /** Shares by name, newest first. The only query that joins a share with a member. */
  const namentliche = (userId: string, id: string, nur?: string[]) => db
    .select({ id: freigabe.bewertungId, email: user.email, einheit: zugehoerigkeit.einheitId, geteiltAm: freigabe.geteiltAm, stand: freigabe.stand })
    .from(freigabe).innerJoin(organisation, eq(organisation.id, freigabe.orgId)).innerJoin(user, eq(user.id, freigabe.userId))
    .innerJoin(zugehoerigkeit, and(eq(zugehoerigkeit.orgId, freigabe.orgId), eq(zugehoerigkeit.userId, freigabe.userId)))
    .where(and(leitung(userId, id), eq(organisation.modus, "namentlich"), nur && inArray(freigabe.bewertungId, nur))).orderBy(desc(freigabe.geteiltAm));

  const geteilt = db.select({ id: freigabe.bewertungId }).from(freigabe)
    .where(and(eq(freigabe.orgId, zugehoerigkeit.orgId), eq(freigabe.userId, zugehoerigkeit.userId)));

  const offeneEinheit = (id: string) => and(eq(einheit.orgId, id), eq(einheit.entfernt, false));

  /** Participation per unit. Stores new anonymous steps before they are shown, so that none ever disappears. */
  async function beteiligung(userId: string, { id, modus }: { id: string; modus: Modus }) {
    return db.transaction(async tx => {
      const [org] = await tx.select({ begonnen: organisation.begonnenStufe, abgeschlossen: organisation.abgeschlossenStufe }).from(organisation)
        .where(and(leitung(userId, id), eq(organisation.modus, modus))).for("update");
      const einheiten = await tx.select({ id: einheit.id, personen: einheit.personen, begonnen: einheit.begonnenStufe, abgeschlossen: einheit.abgeschlossenStufe })
        .from(einheit).where(offeneEinheit(id));
      if (!org) return berechneBeteiligung(modus, einheiten, []);
      // The admin does not count in anonymous mode, since they could subtract themselves.
      const zeilen = await tx.select({
        einheit: zugehoerigkeit.einheitId,
        begonnen: sql<number>`count(*) filter (where ${zugehoerigkeit.begonnen} or ${exists(geteilt)})::int`,
        abgeschlossen: sql<number>`count(*) filter (where ${exists(geteilt)})::int`,
      }).from(zugehoerigkeit).innerJoin(organisation, eq(organisation.id, zugehoerigkeit.orgId))
        .where(and(eq(organisation.id, id), modus === "anonym" ? ne(zugehoerigkeit.userId, userId) : undefined))
        .groupBy(zugehoerigkeit.einheitId);
      if (modus === "namentlich") return berechneBeteiligung(modus, einheiten, zeilen);
      const stufen = [];
      for (const alt of [{ id: null, ...org }, ...einheiten]) {
        const neu = erreichteStufen(alt, zeilen.find(z => z.einheit === alt.id) ?? { begonnen: 0, abgeschlossen: 0 });
        stufen.push({ einheit: alt.id, ...neu });
        if (neu.begonnen === alt.begonnen && neu.abgeschlossen === alt.abgeschlossen) continue;
        const werte = { begonnenStufe: neu.begonnen, abgeschlossenStufe: neu.abgeschlossen };
        if (alt.id) await tx.update(einheit).set(werte).where(eq(einheit.id, alt.id));
        else await tx.update(organisation).set(werte).where(eq(organisation.id, id));
      }
      return berechneBeteiligung(modus, einheiten, stufen);
    });
  }

  /** Members to remind: not the admin, no share, no pending deletion. */
  const saeumige = (id: string, userId?: string) => db.select({ id: user.id, email: user.email, modus: organisation.modus }).from(zugehoerigkeit)
    .innerJoin(organisation, eq(organisation.id, zugehoerigkeit.orgId)).innerJoin(user, eq(user.id, zugehoerigkeit.userId))
    .leftJoin(mitglied, eq(mitglied.userId, user.id))
    .where(and(eq(zugehoerigkeit.orgId, id), userId ? eq(user.id, userId) : undefined, ne(zugehoerigkeit.userId, organisation.adminId),
      isNull(mitglied.loeschungBeantragtAm), notExists(geteilt)));

  /** Open personal invitations to addresses that are neither a member yet nor marked for deletion. */
  const unbeantwortete = (id: string, einladungId?: string) => db.select({ id: einladung.id, email: einladung.email, modus: organisation.modus }).from(einladung)
    .innerJoin(organisation, eq(organisation.id, einladung.orgId))
    .where(and(eq(einladung.orgId, id), einladungId ? eq(einladung.id, einladungId) : undefined, gt(einladung.gueltigBis, jetzt()),
      notExists(db.select({ id: user.id }).from(user).leftJoin(mitglied, eq(mitglied.userId, user.id))
        .leftJoin(zugehoerigkeit, and(eq(zugehoerigkeit.userId, user.id), eq(zugehoerigkeit.orgId, einladung.orgId)))
        .where(and(eq(sql`lower(${user.email})`, einladung.email), or(isNotNull(zugehoerigkeit.userId), isNotNull(mitglied.loeschungBeantragtAm)))))));

  /** Only the recipients learn that they are among them. */
  async function erinnere(id: string) {
    const auftraege = [
      ...(await saeumige(id)).map(m => ({ pfad: `/konto/organisation/${id}`, lies: () => saeumige(id, m.id) })),
      ...(await unbeantwortete(id)).map(e => ({ pfad: `/konto/einladung/${e.id}`, lies: () => unbeantwortete(id, e.id) })),
    ];
    for (const { pfad, lies } of auftraege) {
      try {
        // Sending to many takes a while. Someone may have shared or left, or the mode may have changed.
        const [aktuell] = await lies();
        if (aktuell) await mail.sende(organisationsErinnerungMail(aktuell.email, baseURL, pfad, aktuell.modus));
      } catch {
        console.error("Eine Erinnerung an Mitglieder einer Organisation konnte nicht versendet werden.");
      }
    }
  }

  async function liste(userId: string) {
    return db.select({ ...gruppe, admin: sql<boolean>`${organisation.adminId} = ${userId}` })
      .from(organisation).innerJoin(zugehoerigkeit, eq(organisation.id, zugehoerigkeit.orgId))
      .where(eq(zugehoerigkeit.userId, userId)).orderBy(organisation.name);
  }

  /** The only query over anonymous contributions. Shares wait for the organisation's lock. Stores new groups before their means are shown. */
  async function anonymeWerte(userId: string, id: string): Promise<AnonymeWerte | null> {
    return db.transaction(async tx => {
      const [org] = await tx.select({ id: organisation.id }).from(organisation)
        .where(and(leitung(userId, id), eq(organisation.modus, "anonym"))).for("update");
      if (!org) return null;
      const beitraege = await tx.select({ bewertungId: freigabe.bewertungId, einheit: zugehoerigkeit.einheitId, stand: freigabe.stand }).from(freigabe)
        .innerJoin(bewertung, eq(bewertung.id, freigabe.bewertungId))
        .innerJoin(zugehoerigkeit, and(eq(zugehoerigkeit.orgId, freigabe.orgId), eq(zugehoerigkeit.userId, freigabe.userId)))
        .where(and(eq(freigabe.orgId, id), ne(freigabe.userId, userId)))
        .orderBy(freigabe.geteiltAm, freigabe.userId).for("key share", { of: bewertung });
      const bisher = await tx.select().from(anonymeGruppe).where(eq(anonymeGruppe.orgId, id));
      const { neu, ...werte } = werteAnonymAus(beitraege, bisher, randomUUID);
      if (neu.length) await tx.insert(anonymeGruppe).values(neu.map(z => ({ ...z, orgId: id })));
      return werte;
    });
  }

  return {
    liste,
    /** A personal invitation or, also without an account, a unit's link. */
    async einladung(email: string | null, id: string) {
      const felder = { ...gruppe, einheit: einheit.name };
      const [org] = email === null ? [] : await db.select(felder).from(einladung).innerJoin(organisation, eq(einladung.orgId, organisation.id))
        .leftJoin(einheit, eq(einheit.id, einladung.einheitId)).where(eingeladen(email, id));
      if (org) return org;
      const [ueberLink] = await db.select(felder).from(einheit).innerJoin(organisation, eq(einheit.orgId, organisation.id)).where(offenerLink(id));
      return ueberLink;
    },

    /** What a member needs to start an assessment for the organisation. */
    async vorbereitung(userId: string, id: string) {
      const [org] = await db.select({ ...gruppe, einheit: einheit.name, kontext: organisation.kontext }).from(zugehoerigkeit)
        .innerJoin(organisation, eq(organisation.id, zugehoerigkeit.orgId)).leftJoin(einheit, and(eq(einheit.id, zugehoerigkeit.einheitId), eq(einheit.entfernt, false)))
        .where(eigene(userId, id));
      if (!org) return null;
      const { kontext, ...rest } = org;
      return { ...rest, kommune: kontext?.kommune ?? "", vorgaben: vorgabenText(kontext) };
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
          // Same lock order as sharing: the account, the organisation, then what belongs to it.
          await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
          const [gefunden] = await tx.select({ id: einladung.orgId }).from(einladung).where(eingeladen(person.email, a.einladung))
            .union(tx.select({ id: einheit.orgId }).from(einheit).where(offenerLink(a.einladung)));
          const [org] = gefunden ? await tx.select(gruppe).from(organisation).where(eq(organisation.id, gefunden.id)).for("share") : [];
          // A personal link is single-use, and only the account with the invited address can consume it.
          const [persoenlich] = await tx.select({ id: einladung.orgId, einheit: einladung.einheitId }).from(einladung)
            .where(eingeladen(person.email, a.einladung)).for("update");
          const [ueberLink] = persoenlich ? [] : await tx.select({ id: einheit.orgId, einheit: einheit.id }).from(einheit)
            .where(offenerLink(a.einladung)).for("share");
          const ticket = persoenlich ?? ueberLink;
          if (!org || !ticket) return { fehler: ungueltig };
          if (org.modus !== a.modus) return { fehler: geaendert };
          await tx.insert(zugehoerigkeit).values({ orgId: ticket.id, userId }).onConflictDoNothing();
          const [dabei] = await tx.select({ einheit: zugehoerigkeit.einheitId }).from(zugehoerigkeit).where(eigene(userId, ticket.id)).for("update");
          if (dabei.einheit !== ticket.einheit) {
            // A start and a contribution count in the unit they were made for, so a published group never spans two units.
            const [aktiv] = await tx.select({ id: freigabe.bewertungId }).from(freigabe)
              .where(and(eq(freigabe.orgId, ticket.id), eq(freigabe.userId, userId))).limit(1);
            if (aktiv) return { fehler: "Bitte ziehen Sie zuerst Ihre Freigabe zurück, bevor Sie die Einheit wechseln." };
            await tx.update(zugehoerigkeit).set({ einheitId: ticket.einheit, begonnen: false }).where(eigene(userId, ticket.id));
          }
          if (persoenlich) await tx.delete(einladung).where(eq(einladung.id, a.einladung));
          return { id: ticket.id };
        });
      }
      const id = a.id;
      if (a.aktion === "einladen") {
        const ziel = a.einheit || null;
        const ticket = { id: randomUUID(), einheitId: ziel, gueltigBis: new Date(jetzt().getTime() + 7 * 86400_000) };
        const org = await db.transaction(async tx => {
          const [org] = await tx.select(gruppe).from(organisation).where(leitung(userId, id)).for("share");
          if (!org) return null;
          if (ziel) {
            const [vorhanden] = await tx.select({ id: einheit.id }).from(einheit).where(and(eq(einheit.id, ziel), offeneEinheit(id)));
            if (!vorhanden) return null;
          }
          await tx.insert(einladung).values({ ...ticket, orgId: id, email: a.email })
            .onConflictDoUpdate({ target: [einladung.orgId, einladung.email], set: ticket });
          return org;
        });
        if (!org) return { fehler: verweigert };
        try {
          await mail.sende(einladungsMail(a.email, baseURL, ticket.id, org.modus));
        } catch {
          await db.delete(einladung).where(eq(einladung.id, ticket.id));
          return { fehler: "Die Einladung konnte nicht gesendet werden." };
        }
        return { id };
      }
      if (a.aktion === "vorbereiten") {
        const { kommune, groesse, struktur, vorhaben } = a;
        const [org] = await db.update(organisation).set({ kontext: { kommune, groesse, struktur, vorhaben } })
          .where(leitung(userId, id)).returning({ id: organisation.id });
        return org ?? { fehler: verweigert };
      }
      if (a.aktion === "einheitAnlegen") {
        return db.transaction(async tx => {
          const [org] = await tx.select(gruppe).from(organisation).where(leitung(userId, id)).for("update");
          if (!org) return { fehler: verweigert };
          const [{ anzahl }] = await tx.select({ anzahl: count() }).from(einheit).where(offeneEinheit(id));
          if (anzahl >= MAX_EINHEITEN) return { fehler: `Mehr als ${MAX_EINHEITEN} Einheiten sind nicht möglich.` };
          await tx.insert(einheit).values({ id: randomUUID(), orgId: id, name: a.name, personen: a.personen });
          return { id };
        });
      }
      if (a.aktion === "einheitLoeschen") {
        return db.transaction(async tx => {
          // The organisation first: deleting also updates invitations and memberships, which others lock before the unit.
          const [org] = await tx.select(gruppe).from(organisation).where(leitung(userId, id)).for("update");
          if (!org) return { fehler: verweigert };
          if (org.modus === "anonym") {
            // Merging its members with those of another unit would reveal who of them took part.
            const [entfernt] = await tx.update(einheit).set({ entfernt: true, link: null, linkBis: null })
              .where(and(eq(einheit.id, a.einheit), offeneEinheit(id))).returning({ id: einheit.orgId });
            await tx.update(einladung).set({ einheitId: null }).where(and(eq(einladung.orgId, id), eq(einladung.einheitId, a.einheit)));
            return entfernt ?? { fehler: verweigert };
          }
          const [weg] = await tx.delete(einheit).where(and(eq(einheit.id, a.einheit), eq(einheit.orgId, id))).returning({ id: einheit.orgId });
          return weg ?? { fehler: verweigert };
        });
      }
      if (a.aktion === "einheitAendern" || a.aktion === "linkErneuern" || a.aktion === "linkSperren") {
        const diese = and(eq(einheit.id, a.einheit), offeneEinheit(id),
          exists(db.select({ id: organisation.id }).from(organisation).where(leitung(userId, id))));
        const [org] = await db.update(einheit).set(a.aktion === "einheitAendern" ? { name: a.name, personen: a.personen }
            : a.aktion === "linkSperren" ? { link: null, linkBis: null }
              : { link: randomUUID(), linkBis: new Date(jetzt().getTime() + LINK_TAGE * 86400_000) }).where(diese).returning({ id: einheit.orgId });
        return org ?? { fehler: verweigert };
      }
      if (a.aktion === "beginnen") {
        return db.transaction(async tx => {
          // Only under the mode the member saw. The lock keeps a late start from surviving the change of mode.
          const [org] = await tx.select({ id: organisation.id }).from(organisation).where(and(eq(organisation.id, id), eq(organisation.modus, a.modus))).for("share");
          const [neu] = org ? await tx.update(zugehoerigkeit).set({ begonnen: true }).where(eigene(userId, id)).returning({ id: zugehoerigkeit.orgId }) : [];
          return neu ?? { fehler: verweigert };
        });
      }
      if (a.aktion === "erinnern") {
        if (!(await db.select({ id: organisation.id }).from(organisation).where(leitung(userId, id))).length) return { fehler: verweigert };
        // Claimed before sending: a second click or a failed send never mails everyone twice.
        const [org] = await db.update(organisation).set({ erinnertAm: jetzt() })
          .where(and(leitung(userId, id), or(isNull(organisation.erinnertAm), lte(organisation.erinnertAm, new Date(jetzt().getTime() - ERINNERUNG_TAGE * 86400_000)))))
          .returning({ id: organisation.id });
        if (!org) return { fehler: `Eine Erinnerung ist höchstens alle ${ERINNERUNG_TAGE} Tage möglich.` };
        // Not awaited: the duration would tell how many members are missing.
        imHintergrund(erinnere(id).catch(() => console.error("Erinnerungen konnten nicht vorbereitet werden.")));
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
          // The assessments stay bound to this organisation as anonymous, so none can be named later.
          await tx.delete(freigabe).where(eq(freigabe.orgId, id));
          // Exact participation counts only cover what happens under the named mode.
          await tx.update(zugehoerigkeit).set({ begonnen: false }).where(eq(zugehoerigkeit.orgId, id));
          await tx.delete(einheit).where(and(eq(einheit.orgId, id), eq(einheit.entfernt, true)));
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
        const [quelle] = await tx.select({ stand: bewertung.stand, bindung: bewertung.bindung }).from(bewertung)
          .where(and(eq(bewertung.id, a.bewertung), eq(bewertung.userId, userId), eq(bewertung.revision, a.revision))).for("update");
        if (!quelle) return { fehler: "Bewertung nicht gefunden oder inzwischen geändert. Bitte laden Sie die Seite neu." };
        const b = leseBestehendenBewertungStand(quelle.stand);
        const stand: Beitrag = { ebene: b.kontext.ebene, fragebogenVersion: b.fragebogenVersion, antworten: b.antworten };
        if (!beitragsErgebnis(stand)?.beantworteteFragen) return { fehler: "Bitte wählen Sie eine Bewertung mit Antworten aus der aktuellen Fragebogenfassung." };
        const bindung = anonym ? id : "namentlich";
        if (quelle.bindung && quelle.bindung !== bindung) return { fehler: neueBewertung(anonym ? "für eine andere Auswertung" : "anonym") };
        if (anonym) {
          const [vorhanden] = await tx.select({ id: freigabe.bewertungId }).from(freigabe).where(meine);
          if (vorhanden) return { fehler: "Bitte ziehen Sie zuerst Ihren bisherigen Beitrag zurück." };
          const [gezaehlt] = await tx.select({ gruppe: anonymeGruppe.gruppe }).from(anonymeGruppe).where(eq(anonymeGruppe.bewertungId, a.bewertung)).limit(1);
          if (gezaehlt) return { fehler: neueBewertung("für einen Durchschnitt") };
        }
        const katalog = anonym ? null : b.katalog;
        if (katalog) {
          // Each share stores its own copy. Without a limit, sharing one large catalogue into many organisations fills the disk.
          const [{ belegt }] = await tx.select({ belegt: sql<number>`coalesce(sum(pg_column_size(${freigabe.katalog})), 0)`.mapWith(Number) })
            .from(freigabe).where(eq(freigabe.userId, userId));
          if (belegt + Buffer.byteLength(JSON.stringify(katalog)) > MAX_SPEICHER_PRO_KONTO) return { fehler: freigabenVoll };
        }
        await tx.update(bewertung).set({ bindung }).where(eq(bewertung.id, a.bewertung));
        const [neu] = await tx.insert(freigabe).values({
          orgId: id, userId, bewertungId: a.bewertung, geteiltAm: jetzt(), stand,
          katalog,
        }).onConflictDoNothing().returning({ id: freigabe.orgId });
        return neu ?? { fehler: "Diese Bewertung ist schon freigegeben." };
      });
    },

    async ansicht(userId: string, id: string) {
      const org = (await liste(userId)).find(o => o.id === id);
      if (!org) return null;
      const eigeneFreigaben = await db.select({
        id: freigabe.bewertungId, geteiltAm: freigabe.geteiltAm,
        // Written out: Drizzle drops the table name of a column in a single-table query.
        zaehlt: sql<boolean>`not exists (select 1 from ${anonymeGruppe} g where g.org_id = freigabe.org_id and g.bewertung_id = freigabe.bewertung_id and g.gruppe = ${ALTE_GRUPPE})`,
      }).from(freigabe)
        .where(and(eq(freigabe.orgId, id), eq(freigabe.userId, userId)));
      const basis = { org, eigeneFreigaben };
      if (!org.admin) return { ...basis, leitung: null };
      const [{ kontext, erinnertAm }] = await db.select({ kontext: organisation.kontext, erinnertAm: organisation.erinnertAm }).from(organisation).where(leitung(userId, id));
      const alle = await alleEinheiten(id);
      const einheiten = alle.filter(e => !e.entfernt).map(({ id, name, personen, link, linkBis }) => ({ id, name, personen, link, linkBis }));
      const vorbereitet = {
        kontext, einheiten, erinnertAm, beteiligung: await beteiligung(userId, org),
        /** Published averages of a removed unit stay visible, otherwise the total would not add up. */
        namen: eindeutigeNamen(alle),
      };
      if (org.modus === "anonym") return { ...basis, leitung: { ...vorbereitet, werte: await anonymeWerte(userId, id), freigaben: [] } };
      return { ...basis, leitung: { ...vorbereitet, werte: null, freigaben: await namentliche(userId, id) } };
    },

    /** The combined report. Rereads everything from the selection's IDs; null without a match for this admin and mode. */
    async bericht(userId: string, auswahl: BerichtAuswahl): Promise<{ bericht: Bericht; kontext: OrgKontext | null } | null> {
      const [org] = await db.select({ name: organisation.name, kontext: organisation.kontext }).from(organisation)
        .where(and(leitung(userId, auswahl.id), eq(organisation.modus, auswahl.modus)));
      if (!org) return null;
      const kopf = { organisation: org.name, kommune: org.kontext?.kommune ?? "", modus: auswahl.modus, erstelltAm: jetzt().toISOString() };
      if (auswahl.modus === "anonym") {
        const werte = await anonymeWerte(userId, auswahl.id);
        const teil = werte && anonymerBericht(werte.einheiten, auswahl.einheiten, eindeutigeNamen(await alleEinheiten(auswahl.id)));
        // A unit that shows nothing yet is ignored like an unknown one, so asking for it tells nothing.
        return teil && { bericht: { ...kopf, ...teil, fehlend: 0 }, kontext: org.kontext };
      }
      const ids = [...new Set(auswahl.bewertungen)];
      const freigaben = await namentliche(userId, auswahl.id, ids);
      if (!freigaben.length) return null;
      return { bericht: { ...kopf, ...namentlicherBericht(freigaben, eindeutigeNamen(await alleEinheiten(auswahl.id))), fehlend: ids.length - freigaben.length }, kontext: org.kontext };
    },

    async freigabe(userId: string, id: string, bewertungId: string) {
      const [teil] = await db.select({ email: user.email, geteiltAm: freigabe.geteiltAm, stand: freigabe.stand, katalog: freigabe.katalog })
        .from(freigabe).innerJoin(organisation, eq(organisation.id, freigabe.orgId)).innerJoin(user, eq(user.id, freigabe.userId))
        .where(and(leitung(userId, id), eq(organisation.modus, "namentlich"), eq(freigabe.bewertungId, bewertungId)));
      return teil;
    },
  };
}
