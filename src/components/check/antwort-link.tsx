import type { ComponentProps } from "react";

/**
 * Link in an AI reply. An attached document or a web page can talk the model into a link that
 * carries document text in its address, so the target's host always stands next to the link text.
 * Opening it in a new tab keeps the page, which alone holds the attached documents.
 */
export function AntwortLink({ href = "", children }: ComponentProps<"a">) {
  const host = fremderHost(href);
  if (!host) return <a href={href}>{children}</a>;
  return <><a href={href} target="_blank" rel="noopener noreferrer">{children}</a>{children !== href && ` (${host})`}</>;
}

/** Resolved like in a browser, so `//host` counts as another site. */
function fremderHost(href: string): string | null {
  const eigene = "app.invalid";
  try {
    const { protocol, host } = new URL(href, `https://${eigene}`);
    return /^https?:$/.test(protocol) && host !== eigene ? host : null;
  } catch { return null; }
}
