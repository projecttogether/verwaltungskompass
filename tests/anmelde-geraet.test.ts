import test from "node:test";
import assert from "node:assert/strict";
import { like, sql } from "drizzle-orm";
import { anfrage, letzterCode, testKonten } from "./konto-fixtures";
import { erstelleGeraeteNachweis, GERAET_TAGE } from "../src/lib/anmelde-geraet";
import { session, user, verification } from "../src/lib/db/schema";

const INHABERIN = "inhaberin@kommune.example";
const MINUTE = 60_000;
const TAG = 24 * 60 * MINUTE;
const SENDEN = "/api/auth/email-otp/send-verification-otp";
const ANMELDEN = "/api/auth/sign-in/email-otp";
const PRUEFEN = "/api/auth/email-otp/check-verification-otp";

type Konten = Awaited<ReturnType<typeof testKonten>>;

/** A browser that keeps the cookies it receives. */
function browser({ dienste }: Konten) {
  const cookies = new Map<string, string>();
  const sende = async (pfad: string, body?: unknown) => {
    const cookie = [...cookies].map(([name, wert]) => `${name}=${wert}`).join("; ");
    const res = await dienste.auth.handler(anfrage(pfad, { body, cookie: cookie || undefined }));
    for (const c of res.headers.getSetCookie()) {
      const [, name, wert] = /^([^=]+)=([^;]*)/.exec(c)!;
      if (/max-age=0/i.test(c)) cookies.delete(name);
      else cookies.set(name, wert);
    }
    return res;
  };
  return {
    cookies,
    sende,
    fordereAn: (email = INHABERIN) => sende(SENDEN, { email, type: "sign-in" }),
    melde: (otp: string, email = INHABERIN) => sende(ANMELDEN, { email, otp }),
    abmelden: () => sende("/api/auth/sign-out", {}),
  };
}

const falscherCode = (code: string, i = 1) => String((Number(code) + i) % 1_000_000).padStart(6, "0");

async function bekannterBrowser(konten: Konten, email = INHABERIN) {
  const b = browser(konten);
  assert.equal((await b.fordereAn(email)).status, 200);
  assert.equal((await b.melde(letzterCode(konten.mails), email)).status, 200);
  assert.equal((await b.abmelden()).status, 200);
  assert.deepEqual([...b.cookies.keys()], ["better-auth.geraet"], "only the proof outlives the sign-out");
  return b;
}

/** Clock the limits use. Better Auth itself keeps using the real time for code expiry. */
function uhr() {
  let jetzt = Date.parse("2027-01-04T08:00:00Z");
  return { jetzt: () => new Date(jetzt), vor: (ms: number) => { jetzt += ms; } };
}

test("a stranger who uses up every code cannot lock out the owner", async (t) => {
  const zeit = uhr();
  const konten = await testKonten({ jetzt: zeit.jetzt });
  t.after(konten.schliessen);
  const inhaberin = await bekannterBrowser(konten);
  zeit.vor(TAG);
  konten.mails.length = 0;

  const fremd = browser(konten);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 5; j++) assert.equal((await fremd.fordereAn()).status, 200);
    zeit.vor(10 * MINUTE);
  }
  const gesperrt = await fremd.fordereAn();
  assert.deepEqual([gesperrt.status, (await gesperrt.json()).code], [429, "CODES_PRO_TAG"]);
  assert.equal((await browser(konten).fordereAn()).status, 429, "a browser without proof shares the used-up allowance");
  assert.equal(konten.mails.length, 20, "a stranger still triggers at most 20 mails a day");

  assert.equal((await inhaberin.fordereAn()).status, 200);
  const code = letzterCode(konten.mails);
  // The stranger also tries to spend the attempts of the owner's code.
  for (let i = 1; i <= 20; i++) assert.notEqual((await fremd.sende(i % 2 ? ANMELDEN : PRUEFEN, { email: INHABERIN, type: "sign-in", otp: falscherCode(code, i) })).status, 200);
  assert.equal((await inhaberin.melde(code)).status, 200);
  assert.equal((await (await inhaberin.sende("/api/auth/get-session")).json()).user.email, INHABERIN);
});

test("a stranger's request does not replace the owner's pending code, and neither code works for the other", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const inhaberin = await bekannterBrowser(konten);
  const fremd = browser(konten);
  await inhaberin.fordereAn();
  const eigener = letzterCode(konten.mails);
  await fremd.fordereAn();
  const fremder = letzterCode(konten.mails);
  if (eigener !== fremder) {
    assert.equal((await fremd.melde(eigener)).status, 400, "the owner's code only works in a known browser");
    assert.equal((await inhaberin.melde(fremder)).status, 400);
  }
  assert.equal((await inhaberin.melde(eigener)).status, 200);
});

test("no typed address reaches the codes or the allowance of known browsers", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const inhaberin = await bekannterBrowser(konten);
  await inhaberin.fordereAn();
  const code = letzterCode(konten.mails);
  const [{ identifier }] = await konten.dienste.db.select().from(verification).where(like(verification.identifier, "geraet-%"));
  const [{ id }] = await konten.dienste.db.select().from(user);
  assert.equal(identifier, `geraet-${id}`, "the key holds no address");
  const fremd = browser(konten);
  for (const email of [identifier, id, `geraet-${INHABERIN}`, `bekannt:${INHABERIN}`, `-otp-${INHABERIN}`]) {
    for (const type of ["sign-in", "email-verification", "forget-password", "change-email"]) {
      for (const pfad of [SENDEN, ANMELDEN, PRUEFEN]) assert.notEqual((await fremd.sende(pfad, { email, type, otp: code })).status, 500);
    }
  }
  assert.notEqual((await inhaberin.melde(code, ` ${INHABERIN}`)).status, 200, "Better Auth would create a second account for it");
  assert.equal((await inhaberin.melde(code)).status, 200);
});

test("parallel guessing gets 100 tries a day without proof, and 100 more only with it", async (t) => {
  const zeit = uhr();
  const konten = await testKonten({ jetzt: zeit.jetzt });
  t.after(konten.schliessen);
  const { db } = konten.dienste;
  const mitNachweis = await bekannterBrowser(konten);
  zeit.vor(TAG);
  konten.mails.length = 0;

  // Better Auth writes a code back with a higher count after each wrong guess it compared.
  await db.execute(sql`CREATE TABLE vergleiche (wert text)`);
  await db.execute(sql`CREATE FUNCTION merke() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN INSERT INTO vergleiche VALUES (NEW.value); RETURN NEW; END'`);
  await db.execute(sql`CREATE TRIGGER merke AFTER INSERT OR UPDATE ON verification FOR EACH ROW EXECUTE FUNCTION merke()`);
  const verglichen = async () => (await db.execute(sql`SELECT count(*)::int AS n FROM vergleiche WHERE wert NOT LIKE '%:0'`) as { rows: { n: number }[] }).rows[0].n;

  for (const [nr, b] of [browser(konten), mitNachweis].entries()) {
    for (let fenster = 0; fenster < 5; fenster++) {
      for (let i = 0; i < 5; i++) {
        const gesendet = (await b.fordereAn()).status;
        assert.equal(gesendet, fenster < 4 ? 200 : 429);
        if (gesendet !== 200) continue;
        const code = letzterCode(konten.mails);
        // Parallel guesses block each other; each round compares at least one.
        for (let runde = 0; runde < 5; runde++) {
          const raten = await Promise.all(Array.from({ length: 6 }, (_, k) => b.melde(falscherCode(code, 1 + runde * 6 + k))));
          assert.ok(raten.every((res) => res.status === 400 || res.status === 403));
        }
        assert.notEqual((await b.melde(code)).status, 200, "a spent code no longer signs in");
      }
      // Requesting in parallel gets no further codes either.
      assert.ok((await Promise.all(Array.from({ length: 8 }, () => b.fordereAn()))).every((res) => res.status === 429));
      zeit.vor(10 * MINUTE);
    }
    assert.equal(konten.mails.length, 20 * (nr + 1));
    assert.equal(await verglichen(), 100 * (nr + 1), "guesses compared with a code");
  }
});

test("the proof appears only after a successful sign-in and answers do not tell whether an account exists", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  await bekannterBrowser(konten);
  const antworten = [];
  for (const email of [INHABERIN, "niemand@kommune.example"]) {
    const b = browser(konten);
    const senden = await b.fordereAn(email);
    const falsch = await b.melde(falscherCode(letzterCode(konten.mails)), email);
    assert.equal(b.cookies.size, 0);
    antworten.push([senden.status, await senden.text(), [...senden.headers.keys()], falsch.status, await falsch.text(), [...falsch.headers.keys()]]);
  }
  assert.deepEqual(antworten[0], antworten[1]);

  const b = browser(konten);
  await b.fordereAn();
  const res = await b.melde(letzterCode(konten.mails));
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("better-auth.geraet="))!;
  assert.match(cookie, /Max-Age=31536000/i);
  assert.match(cookie, /Path=\/api\/auth(;|$)/i);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  // The proof alone is no session.
  b.cookies.delete("better-auth.session_token");
  assert.equal(await (await b.sende("/api/auth/get-session")).json(), null);
});

test("a copied or re-signed proof gives no second allowance", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const anna = await bekannterBrowser(konten, "anna@kommune.example");
  const echt = anna.cookies.get("better-auth.geraet")!;
  // Anna's sign-in above already used one of the five codes; the other address has all five.
  const fremd = browser(konten);
  for (let i = 0; i < 4; i++) assert.equal((await fremd.fordereAn("anna@kommune.example")).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await fremd.fordereAn("bea@kommune.example")).status, 200);

  assert.equal((await anna.fordereAn("bea@kommune.example")).status, 429, "Anna's proof does not count for another address");
  const [{ id }] = await konten.dienste.db.select().from(user);
  const andererSchluessel = erstelleGeraeteNachweis("another-secret-".padEnd(40, "x"), Date.now).ergaenze(undefined, id);
  fremd.cookies.set("better-auth.geraet", andererSchluessel);
  assert.equal((await fremd.fordereAn("anna@kommune.example")).status, 429, "a proof from before a secret change is worthless");
  fremd.cookies.set("better-auth.geraet", echt);
  assert.equal((await fremd.fordereAn("anna@kommune.example")).status, 200, "the genuine proof does count");
});

test("the proof ends with its account, also after signing up again, and the database keeps no trace", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const b = await bekannterBrowser(konten);
  const altesCookie = b.cookies.get("better-auth.geraet")!;
  const { db, konten: verwaltung } = konten.dienste;
  const [{ id }] = await db.select().from(user);
  await verwaltung.beantrageLoeschung(id);
  // Until the removal the owner must be able to sign in and restore the account.
  await b.fordereAn();
  const offen = letzterCode(konten.mails);
  assert.equal((await db.select().from(verification))[0].identifier, `geraet-${id}`);
  assert.equal(await verwaltung.loescheEndgueltig(id), true);
  for (const tabelle of [user, session, verification]) assert.equal((await db.select().from(tabelle)).length, 0);
  assert.notEqual((await b.melde(offen)).status, 200, "a pending code goes with the account");

  // Someone signs up with the address again: the old proof selects the shared allowance.
  const neu = browser(konten);
  await neu.fordereAn();
  assert.equal((await neu.melde(letzterCode(konten.mails))).status, 200);
  // The first sign-in and the new sign-up used two of the five shared codes.
  for (let i = 0; i < 3; i++) assert.equal((await browser(konten).fordereAn()).status, 200);
  b.cookies.set("better-auth.geraet", altesCookie);
  assert.equal((await b.fordereAn()).status, 429);
  assert.equal((await neu.fordereAn()).status, 200, "the new account's own proof counts");
});

test("existing sessions get the proof when they renew, and codes sent before keep working", async (t) => {
  const konten = await testKonten();
  t.after(konten.schliessen);
  const b = browser(konten);
  await b.fordereAn();
  await b.melde(letzterCode(konten.mails));
  // A session from before this feature.
  b.cookies.delete("better-auth.geraet");
  await b.sende("/api/auth/get-session");
  assert.equal(b.cookies.has("better-auth.geraet"), false);
  await b.fordereAn();
  const code = letzterCode(konten.mails);
  await konten.dienste.db.update(session).set({ expiresAt: new Date(Date.now() + 28 * TAG) });
  assert.equal((await (await b.sende("/api/auth/get-session")).json()).user.email, INHABERIN);
  assert.equal(b.cookies.has("better-auth.geraet"), true);
  assert.equal((await b.melde(code)).status, 200, "a code from the shared allowance still signs in");
});

test("the proof holds for its account and secret, for a year", () => {
  let jetzt = Date.parse("2027-01-04T08:00:00Z");
  const nachweis = erstelleGeraeteNachweis("geheim-a", () => jetzt);
  const wert = nachweis.ergaenze(undefined, "anna");
  assert.equal(nachweis.gilt(wert, "anna"), true);
  assert.equal(nachweis.gilt(wert, "bea"), false);
  assert.equal(erstelleGeraeteNachweis("geheim-b", () => jetzt).gilt(wert, "anna"), false);
  assert.doesNotMatch(wert, /anna/);
  for (const kaputt of [undefined, "", ".", "x", wert.slice(0, -1), wert.replace(/^\d+/, (tag) => String(Number(tag) - 1)), `0${wert}`]) {
    assert.equal(nachweis.gilt(kaputt, "anna"), false);
  }

  // Renewing replaces the entry; other accounts stay, up to five.
  let mehrere = wert;
  jetzt += TAG;
  for (const name of ["anna", "b", "c", "d", "e"]) mehrere = nachweis.ergaenze(mehrere, name);
  assert.equal(mehrere.split(".").length, 5);
  assert.equal(nachweis.gilt(mehrere, "anna"), true);
  mehrere = nachweis.ergaenze(mehrere, "f");
  assert.equal(mehrere.split(".").length, 5);
  assert.equal(nachweis.gilt(mehrere, "anna"), false, "the oldest entry gives way");

  jetzt += (GERAET_TAGE - 1) * TAG;
  assert.equal(nachweis.gilt(mehrere, "f"), true);
  jetzt += TAG;
  assert.equal(nachweis.gilt(mehrere, "f"), false);
});
