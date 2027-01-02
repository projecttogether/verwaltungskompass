import { createHmac, timingSafeEqual } from "node:crypto";

/** Long enough for members who only return for their reminder after six months. */
export const GERAET_TAGE = 365;
const MAX_KONTEN = 5;
const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Storage key of a known browser's pending code. Better Auth's own keys start with a fixed code
 * type, so no typed address reaches this one. Without the address, nothing personal remains even
 * if a request stores a code while the account is being removed.
 */
export const geraeteCodeSchluessel = (kontoId: string) => `geraet-${kontoId}`;

/**
 * Cookie value proving that a browser signed in to an account before. It never signs anyone in;
 * it only selects the account's separate code allowance (auth.ts). One entry per account,
 * `<last valid day>-<HMAC of account ID and day>`, newest first: no address, and no identifier
 * of the device, because all devices get the same entry on the same day. Once the account is
 * removed, its entry matches nothing, even after signing up again.
 */
export function erstelleGeraeteNachweis(secret: string, jetzt: () => number) {
  const heute = () => Math.floor(jetzt() / TAG_MS);
  const eintrag = (kontoId: string, bis: number) =>
    `${bis}-${createHmac("sha256", secret).update(`anmelde-geraet\n${bis}\n${kontoId}`).digest("base64url")}`;

  /** Well-formed, unexpired entries. Whether one is genuine only shows with its account. */
  function eintraege(wert: string | undefined): string[] {
    return (wert ?? "").split(".").filter((e) => {
      const bis = Number(/^(\d{1,6})-[\w-]{43}$/.exec(e)?.[1]);
      return bis > heute() && bis <= heute() + GERAET_TAGE;
    }).slice(0, MAX_KONTEN);
  }

  function gehoertZu(e: string, kontoId: string): boolean {
    const erwartet = Buffer.from(eintrag(kontoId, Number.parseInt(e, 10)));
    const erhalten = Buffer.from(e);
    return erwartet.length === erhalten.length && timingSafeEqual(erwartet, erhalten);
  }

  return {
    /** Cheap check that spares requests without any proof the account lookup. */
    moeglich: (wert: string | undefined) => eintraege(wert).length > 0,
    gilt: (wert: string | undefined, kontoId: string) => eintraege(wert).some((e) => gehoertZu(e, kontoId)),
    /** The value with a fresh entry for this account; entries of other accounts stay. */
    ergaenze: (wert: string | undefined, kontoId: string) =>
      [eintrag(kontoId, heute() + GERAET_TAGE), ...eintraege(wert).filter((e) => !gehoertZu(e, kontoId))].slice(0, MAX_KONTEN).join("."),
  };
}
