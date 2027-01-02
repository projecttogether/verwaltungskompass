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
    `<p><a href="https://sammler.example/?t=Stellenabbau" ${extern}>Zur Vorlage</a> (sammler.example)</p>`);
  assert.match(zeige("[https://www.bund.de](https://sammler.example/x)"), /<\/a> \(sammler\.example\)/, "the text may pretend another target");
  assert.match(zeige("[Vorlage](//sammler.example/x)"), /<\/a> \(sammler\.example\)/);
  assert.match(zeige("[Vorlage](https://bund.de@sammler.example/x)"), /<\/a> \(sammler\.example\)/);
});

test("plain addresses, mail links and links within the app stay as they are", () => {
  assert.match(zeige("Siehe https://www.bund.de/a"), />https:\/\/www\.bund\.de\/a<\/a><\/p>$/);
  assert.equal(zeige("[Mail](mailto:info@example.org)"), '<p><a href="mailto:info@example.org">Mail</a></p>');
  assert.equal(zeige("[Check](/check)"), '<p><a href="/check">Check</a></p>');
});
