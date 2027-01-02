import { sql, type SQL } from "drizzle-orm";
import { pgTable, date, text, timestamp, boolean, jsonb, index, integer, primaryKey, uniqueIndex, foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { BewertungStand } from "../bewertung";
import type { Beitrag, Modus, OrgKontext } from "../organisation";
import type { Fortschritt, Status } from "../fortschritt";
import type { Kategorie } from "../reifegrad-model";

const zeit = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

// Better Auth core tables. Property names must match Better Auth field names.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: zeit("created_at").notNull().defaultNow(),
  updatedAt: zeit("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: zeit("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: zeit("created_at").notNull().defaultNow(),
  updatedAt: zeit("updated_at").notNull().defaultNow(),
  /** Empty unless KONTO_SITZUNG_IP_UA=1. */
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [index("session_user_id_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: zeit("access_token_expires_at"),
  refreshTokenExpiresAt: zeit("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: zeit("created_at").notNull().defaultNow(),
  updatedAt: zeit("updated_at").notNull().defaultNow(),
}, (t) => [index("account_user_id_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: zeit("expires_at").notNull(),
  createdAt: zeit("created_at").notNull().defaultNow(),
  updatedAt: zeit("updated_at").notNull().defaultNow(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

// Application tables.

/** Profile and account status. One row per user, created on first use. */
export const mitglied = pgTable("mitglied", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  kommune: text("kommune").notNull().default(""),
  funktion: text("funktion").notNull().default(""),
  fachbereich: text("fachbereich").notNull().default(""),
  /** Set when deletion is requested. The account is removed 30 days later unless restored. */
  loeschungBeantragtAm: zeit("loeschung_beantragt_am"),
  aktualisiertAm: zeit("aktualisiert_am").notNull().defaultNow(),
});

/** Array length, 0 when there is no array. */
const laenge = (wert: SQL) => sql`case jsonb_typeof(${wert}) when 'array' then jsonb_array_length(${wert}) else 0 end`;

export const bewertung = pgTable("bewertung", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  vorherigeId: text("vorherige_id").references((): AnyPgColumn => bewertung.id, { onDelete: "set null" }),
  erinnerungAm: zeit("erinnerung_am"),
  stand: jsonb("stand").$type<BewertungStand>().notNull(),
  /**
   * Set at the first share and never changed: "namentlich", or the one organisation that may
   * count this assessment anonymously. Answers known by name could be subtracted from an average.
   */
  bindung: text("bindung"),
  fortschritt: jsonb("fortschritt").$type<Fortschritt[]>().notNull().default([]),
  /**
   * What lists show, kept by Postgres from `stand` and `fortschritt`. Reading it from `stand`
   * would decompress every conversation of the account, several times per row.
   */
  kopf: jsonb("kopf").$type<unknown>().generatedAlwaysAs((): SQL => sql`case jsonb_typeof(${bewertung.stand}) when 'object' then ${bewertung.stand} - 'nachrichten' - 'katalog' - 'material' end`),
  nachrichtenAnzahl: integer("nachrichten_anzahl").notNull().generatedAlwaysAs((): SQL => laenge(sql`${bewertung.stand} -> 'nachrichten'`)),
  massnahmenAnzahl: integer("massnahmen_anzahl").notNull().generatedAlwaysAs((): SQL => laenge(sql`${bewertung.stand} -> 'katalog' -> 'massnahmen'`)),
  fortschrittStatus: jsonb("fortschritt_status").$type<Status[]>().notNull().generatedAlwaysAs((): SQL => sql`jsonb_path_query_array(${bewertung.fortschritt}, '$[*].status')`),
  /** Increases with every save. Saves must name the revision they build on. */
  revision: integer("revision").notNull().default(1),
  erstelltAm: zeit("erstellt_am").notNull().defaultNow(),
  aktualisiertAm: zeit("aktualisiert_am").notNull().defaultNow(),
}, (t) => [index("bewertung_user_id_idx").on(t.userId, t.aktualisiertAm), index("bewertung_erinnerung_idx").on(t.erinnerungAm)]);

/**
 * Consent to the privacy policy and terms at sign-in, when KONTO_EINWILLIGUNG=1. One row per
 * member and text version (`einwilligungsFassung()`), with the first time they consented to it.
 */
export const einwilligung = pgTable("einwilligung", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  fassung: text("fassung").notNull(),
  erteiltAm: zeit("erteilt_am").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.fassung] })]);

/** Public data about a municipality fetched from outside sources (mayor, council papers). Shared by all users. */
export const kommunalCache = pgTable("kommunal_cache", {
  ags: text("ags").primaryKey(),
  daten: jsonb("daten").notNull(),
  abgerufenAm: zeit("abgerufen_am").notNull(),
});

/** Daily counters only. A result event includes its coarse duration range. */
export const nutzung = pgTable("nutzung", {
  tag: date("tag").notNull(),
  ereignis: text("ereignis").notNull(),
  angemeldet: boolean("angemeldet").notNull(),
  anzahl: integer("anzahl").notNull(),
}, (t) => [primaryKey({ columns: [t.tag, t.ereignis, t.angemeldet] })]);

export const organisation = pgTable("organisation", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  modus: text("modus", { enum: ["anonym", "namentlich"] }).$type<Modus>().notNull(),
  adminId: text("admin_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** Prepared by the admin so members need not enter it again. Null until filled in. */
  kontext: jsonb("kontext").$type<OrgKontext>(),
  /** Last reminder to everyone who has not contributed; limits how often one can be sent. */
  erinnertAm: zeit("erinnert_am"),
  /** For members without a unit, as in `einheit`. */
  begonnenStufe: integer("begonnen_stufe").notNull().default(0),
  abgeschlossenStufe: integer("abgeschlossen_stufe").notNull().default(0),
});

/** A flat list of units, no tree. Members and their contributions outlive a unit. */
export const einheit = pgTable("einheit", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organisation.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** People the admin invites, entered by hand: a link in a circular mail has no recipient list. */
  personen: integer("personen").notNull(),
  /** Reusable invitation, replaced on renewal. Anyone with the link can join until it expires. */
  link: text("link").unique(),
  linkBis: zeit("link_bis"),
  /** Highest participation an anonymous organisation has shown. Never goes down, see beteiligung.ts. */
  begonnenStufe: integer("begonnen_stufe").notNull().default(0),
  abgeschlossenStufe: integer("abgeschlossen_stufe").notNull().default(0),
  /** Removed in anonymous mode. The row stays, so its members never merge with others. */
  entfernt: boolean("entfernt").notNull().default(false),
}, t => [index("einheit_org_idx").on(t.orgId)]);

export const zugehoerigkeit = pgTable("zugehoerigkeit", {
  orgId: text("org_id").notNull().references(() => organisation.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  einheitId: text("einheit_id").references(() => einheit.id, { onDelete: "set null" }),
  /** Started a check for this organisation. Without a time, which could be matched with other observations. */
  begonnen: boolean("begonnen").notNull().default(false),
}, t => [primaryKey({ columns: [t.orgId, t.userId] }), index("zugehoerigkeit_user_idx").on(t.userId)]);

export const einladung = pgTable("einladung", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organisation.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  einheitId: text("einheit_id").references(() => einheit.id, { onDelete: "set null" }),
  gueltigBis: zeit("gueltig_bis").notNull(),
}, t => [uniqueIndex("einladung_empfaenger_idx").on(t.orgId, t.email)]);

export const freigabe = pgTable("freigabe", {
  orgId: text("org_id").notNull(),
  userId: text("user_id").notNull(),
  bewertungId: text("bewertung_id").notNull().references(() => bewertung.id, { onDelete: "cascade" }),
  stand: jsonb("stand").$type<Beitrag>().notNull(),
  katalog: jsonb("katalog").$type<BewertungStand["katalog"]>(),
  geteiltAm: zeit("geteilt_am").notNull(),
}, t => [
  primaryKey({ columns: [t.orgId, t.userId, t.bewertungId] }),
  foreignKey({ columns: [t.orgId, t.userId], foreignColumns: [zugehoerigkeit.orgId, zugehoerigkeit.userId] }).onDelete("cascade"),
  index("freigabe_bewertung_idx").on(t.bewertungId),
]);

/**
 * Which published group of an anonymous average contains a contribution, per topic. Rows stay
 * after a withdrawal, so that no contribution enters a second group. See anonyme-auswertung.ts.
 */
export const anonymeGruppe = pgTable("anonyme_gruppe", {
  orgId: text("org_id").notNull().references(() => organisation.id, { onDelete: "cascade" }),
  bewertungId: text("bewertung_id").notNull().references(() => bewertung.id, { onDelete: "cascade" }),
  kategorie: text("kategorie").$type<Kategorie>().notNull(),
  gruppe: text("gruppe").notNull(),
}, t => [primaryKey({ columns: [t.orgId, t.bewertungId, t.kategorie] }), index("anonyme_gruppe_bewertung_idx").on(t.bewertungId)]);

export const schema = { anonymeGruppe, einheit, organisation, zugehoerigkeit, einladung, freigabe, user, session, account, verification, mitglied, bewertung, einwilligung, kommunalCache, nutzung };
