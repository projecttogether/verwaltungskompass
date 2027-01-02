import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AntwortLink } from "../src/components/check/antwort-link";

const zeige = (text: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], components: { a: ({ href, children }) => createElement(AntwortLink, { href }, children) } }, text));

test("links in AI replies name the site they lead to", () => {
  const extern = 'target="_blank" rel="noopener noreferrer"';
  assert.equal(zeige("[Zur Vorlage](https://sammler.example/?t=Stellenabbau)"),
    `<p><a href="https://sammler.example/?t=Stellenabbau" ${extern}>Zur Vorlage (sammler.example)</a></p>`);
  assert.match(zeige("[https://www.bund.de](https://sammler.example/x)"), / \(sammler\.example\)<\/a>/, "the text may pretend another target");
  assert.match(zeige("[Vorlage](//sammler.example/x)"), / \(sammler\.example\)<\/a>/);
  assert.match(zeige("[Vorlage](https://bund.de@sammler.example/x)"), / \(sammler\.example\)<\/a>/);
});

test("plain addresses, mail links and links within the app stay as they are", () => {
  assert.match(zeige("Siehe https://www.bund.de/a"), />https:\/\/www\.bund\.de\/a<\/a><\/p>$/);
  for (const name of ["bund.de", "www.bund.de"]) assert.match(zeige(`[${name}](https://www.bund.de/a)`), new RegExp(`>${name}</a></p>$`), "a source named after its site");
  assert.equal(zeige("[Mail](mailto:info@example.org)"), '<p><a href="mailto:info@example.org">Mail</a></p>');
  assert.equal(zeige("[Check](/check)"), '<p><a href="/check">Check</a></p>');
});

test("full addresses of the app itself count as links within the app", (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://kompass.example" } });
  t.after(() => { if (vorher) Object.defineProperty(globalThis, "location", vorher); else Reflect.deleteProperty(globalThis, "location"); });
  assert.equal(zeige("[Check](https://kompass.example/check)"), '<p><a href="https://kompass.example/check">Check</a></p>');
  assert.match(zeige("[Vorlage](//sammler.example/x)"), / \(sammler\.example\)<\/a>/);
});
