import type { ComponentProps } from "react";

/**
 * Link in an AI reply. An attached document or a web page can talk the model into a link that
 * carries document text in its address, so the link text always ends with the target's host,
 * also for screen readers. This includes sources: the model can write such a list itself.
 * Opening it in a new tab keeps the page, which alone holds the attached documents.
 */
export function AntwortLink({ href = "", children }: ComponentProps<"a">) {
  const host = fremderHost(href);
  if (!host) return <a href={href}>{children}</a>;
  const nenntZiel = typeof children === "string" && [href, host, host.replace(/^www\./, "")].includes(children);
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}{!nenntZiel && ` (${host})`}</a>;
}

/** Resolved like in a browser, so `//host` counts as another site. Null for links within the app and mail links. */
function fremderHost(href: string): string | null {
  const eigene = globalThis.location?.origin ?? "https://app.invalid";
  try {
    const { protocol, host, origin } = new URL(href, eigene);
    return /^https?:$/.test(protocol) && origin !== eigene ? host : null;
  } catch { return null; }
}
