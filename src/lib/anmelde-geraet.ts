import { createHmac, timingSafeEqual } from "node:crypto";

/** Long enough for members who only return for their reminder after six months. */
export const GERAET_TAGE = 365;
const MAX_ADRESSEN = 5;
const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Cookie value proving that a browser signed in to an address before. It never signs anyone in;
 * it only selects the address's separate code allowance (auth.ts). One entry per address,
 * `<last valid day>-<HMAC of address and day>`, newest first: no readable address, and no
 * identifier of the device, because all devices get the same entry on the same day.
 */
export function erstelleGeraeteNachweis(secret: string, jetzt: () => number) {
  const heute = () => Math.floor(jetzt() / TAG_MS);
  const normal = (email: string) => email.trim().toLowerCase();
  const eintrag = (email: string, bis: number) =>
    `${bis}-${createHmac("sha256", secret).update(`anmelde-geraet\n${bis}\n${normal(email)}`).digest("base64url")}`;

  /** Well-formed, unexpired entries. Whether one is genuine only shows with its address. */
  function eintraege(wert: string | undefined): string[] {
    return (wert ?? "").split(".").filter((e) => {
      const bis = Number(/^(\d{1,6})-[\w-]{43}$/.exec(e)?.[1]);
      return bis > heute() && bis <= heute() + GERAET_TAGE;
    }).slice(0, MAX_ADRESSEN);
  }

  function gehoertZu(e: string, email: string): boolean {
    const erwartet = Buffer.from(eintrag(email, Number.parseInt(e, 10)));
    const erhalten = Buffer.from(e);
    return erwartet.length === erhalten.length && timingSafeEqual(erwartet, erhalten);
  }

  return {
    gilt: (wert: string | undefined, email: string) => eintraege(wert).some((e) => gehoertZu(e, email)),
    /** The value with a fresh entry for this address; entries of other addresses stay. */
    ergaenze: (wert: string | undefined, email: string) =>
      [eintrag(email, heute() + GERAET_TAGE), ...eintraege(wert).filter((e) => !gehoertZu(e, email))].slice(0, MAX_ADRESSEN).join("."),
  };
}
