import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InhaltText } from "../src/components/startseite/inhalt-text";
import { FRAGEN } from "../src/lib/reifegrad-model";
import { ablaufSchritte, kartenSpalten, leseStartseite, meldeStartseite, startseiteFuer, type Startseite } from "../src/lib/startseite";
import { setzeEnv } from "./fixtures";

/** Points KOMPASS_INHALTE_DIR at a temporary folder with these files. */
function inhalte(t: TestContext, dateien: Record<string, string>) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kompass-startseite-"));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(dateien)) fs.writeFileSync(path.join(ordner, name), text);
  setzeEnv(t, { KOMPASS_INHALTE_DIR: ordner });
  return ordner;
}

function warnungen(t: TestContext) {
  const liste: string[] = [];
  t.mock.method(console, "warn", (text: string) => { liste.push(text); });
  return liste;
}

const KEINE = { hintergrund: [] };

const VOLL = {
  ablauf: { titel: "So geht es", text: { mitKi: "Mit **KI**." } },
  hintergrund: [
    { titel: "Wissensbasis", text: { mitKi: "Die KI nutzt eine Wissensbasis." } },
    { titel: "Grenzen", text: { ohneKi: "Ohne Beratung.", mitKi: "KI kann irren." } },
    { titel: "Entstehung", text: "Gemeinsam entwickelt." },
  ],
  vertrauen: {
    kennzeichen: "Sicherheit",
    titel: "Was Ihre IT wissen muss",
    karten: [
      { symbol: "schloss", titel: "Anbieter", text: { mitKi: "KI-Anbieter mit Vertrag." } },
      { symbol: "ort", titel: "Standort", text: "Betrieb in einem Beispielrechenzentrum." },
    ],
  },
  datenschutz: { titel: "Datenschutz", text: "Kurz gesagt." },
  stimmen: {
    titel: "Stimmen",
    zitate: [{ zitat: "Hilfreich.", name: "Erika Beispiel", funktion: "Amtsleitung" }],
    referenzen: [{ name: "Beispielstadt", url: "https://example.org", logo: "/marke/referenzen/beispielstadt.svg" }],
  },
  betreiber: { titel: "Über uns", text: "Ein Beispielverein.", link: { text: "Website", url: "https://example.org" } },
  kontakt: { titel: "Kontakt", links: [{ text: "E-Mail", url: "mailto:kontakt@example.org" }] },
};

test("the example content is valid and advertises AI only when it is configured", (t) => {
  setzeEnv(t, { KOMPASS_INHALTE_DIR: undefined });
  const meldungen = warnungen(t);
  meldeStartseite();
  assert.deepEqual(meldungen, []);

  const ohne = leseStartseite(false);
  const mit = leseStartseite(true);
  for (const ansicht of [ohne, mit]) {
    for (const abschnitt of ["ablauf", "vertrauen", "datenschutz", "betreiber", "kontakt"] as const) assert.ok(ansicht[abschnitt], abschnitt);
    assert.equal(ansicht.hintergrund.length, 3);
    assert.equal(ansicht.stimmen, undefined, "the example names nobody, so it has no testimonials");
  }
  assert.doesNotMatch(JSON.stringify(ohne), /\bKI\b|künstlich/i);
  assert.match(JSON.stringify(mit), /\bKI\b/);
});

test("the step graphic follows the questionnaire and shows the AI step only with AI", () => {
  const ohne = ablaufSchritte(false);
  assert.deepEqual(ohne.map((s) => s.symbol), ["fragen", "reifegrad"]);
  assert.ok(ohne[0].titel.startsWith(`${FRAGEN.length} Reifegradfragen`));
  assert.doesNotMatch(JSON.stringify(ohne), /\bKI\b/);
  assert.deepEqual(ablaufSchritte(true).map((s) => s.symbol), ["fragen", "reifegrad", "ki"]);
});

test("a missing or empty file hides every section and is reported at start", (t) => {
  for (const dateien of [{}, { "startseite.json": " \n" }] as Record<string, string>[]) {
    const ordner = inhalte(t, dateien);
    assert.deepEqual(leseStartseite(true), KEINE);
    const meldungen = warnungen(t);
    meldeStartseite();
    assert.equal(meldungen.length, 1);
    assert.ok(meldungen[0].includes(ordner) && meldungen[0].includes("startseite.json") && meldungen[0].includes("fehlt oder ist leer"), meldungen[0]);
    t.mock.restoreAll();
  }
});

test("an empty object shows no sections without a warning", (t) => {
  inhalte(t, { "startseite.json": "{}" });
  assert.deepEqual(leseStartseite(true), KEINE);
  const meldungen = warnungen(t);
  meldeStartseite();
  assert.deepEqual(meldungen, []);
});

test("invalid content is rejected as a whole and reported with its path", (t) => {
  const mit = (aenderung: object) => JSON.stringify({ ...VOLL, ...aenderung });
  const faelle: [string, string][] = [
    ["{", "kein gültiges JSON"],
    [mit({ unbekannt: 1 }), "unbekannt"],
    [mit({ betreiber: { ...VOLL.betreiber, link: { text: "X", url: "javascript:alert(1)" } } }), "betreiber.link.url"],
    [mit({ kontakt: { titel: "K", links: [{ text: "X", url: "http://example.org" }] } }), "kontakt.links.0.url"],
    [mit({ kontakt: { titel: "K", links: [{ text: "X", url: "/relativ" }] } }), "kontakt.links.0.url"],
    [mit({ vertrauen: { titel: "V", karten: [{ symbol: "zertifikat", titel: "T", text: "X" }] } }), "vertrauen.karten.0.symbol"],
    [mit({ datenschutz: { titel: " ", text: "X" } }), "datenschutz.titel"],
    [mit({ hintergrund: [{ titel: "T", text: {} }] }), "hintergrund.0.text"],
    [mit({ hintergrund: [{ titel: "T", text: { mitKi: "A", sonst: "B" } }] }), "hintergrund.0.text"],
    [mit({ stimmen: { titel: "S", referenzen: [{ name: "N", logo: "/marke/../../etc/passwd.svg" }] } }), "stimmen.referenzen.0.logo"],
    [mit({ stimmen: { titel: "S", referenzen: [{ name: "N", logo: "https://example.org/logo.svg" }] } }), "stimmen.referenzen.0.logo"],
    [mit({ stimmen: { titel: "S", referenzen: [{ name: "N", url: "mailto:a@example.org" }] } }), "stimmen.referenzen.0.url"],
    [mit({ hintergrund: [{ titel: "T", text: "X", bilder: [{ src: "/marke/../geheim.jpg", alt: "A" }] }] }), "hintergrund.0.bilder.0.src"],
    [mit({ hintergrund: [{ titel: "T", text: "X", bilder: [{ src: "/marke/team.jpg" }] }] }), "hintergrund.0.bilder.0.alt"],
    [mit({ hintergrund: [{ titel: "T", text: "X", bilder: Array(3).fill({ src: "/marke/team.jpg", alt: "A" }) }] }), "hintergrund.0.bilder"],
    [mit({ einstieg: { bild: { src: "https://example.org/foto.jpg", alt: "A" } } }), "einstieg.bild.src"],
    [mit({ einstieg: { bild: { src: "/marke/foto.jpg" } } }), "einstieg.bild.alt"],
  ];
  for (const [datei, erwartet] of faelle) {
    inhalte(t, { "startseite.json": datei });
    assert.deepEqual(leseStartseite(true), KEINE, datei);
    const meldungen = warnungen(t);
    meldeStartseite();
    assert.equal(meldungen.length, 1, datei);
    assert.ok(meldungen[0].includes(erwartet), `${meldungen[0]} should name ${erwartet}`);
    t.mock.restoreAll();
  }
});

test("background cards keep their photos", () => {
  const bild = { src: "/marke/community/team.jpg", alt: "Gruppenfoto" };
  const inhalt = { hintergrund: [{ titel: "Entstehung", text: "Gemeinsam entwickelt.", bilder: [bild] }] } as unknown as Startseite;
  assert.deepEqual(startseiteFuer(inhalt, { ki: false, datenschutzSeite: false }).hintergrund, [
    { titel: "Entstehung", text: "Gemeinsam entwickelt.", bilder: [bild] },
  ]);
});

test("the start keeps its photo", () => {
  const bild = { src: "/marke/workshop.jpg", alt: "Workshop im Freien" };
  const inhalt = { einstieg: { bild }, hintergrund: [] } as unknown as Startseite;
  assert.deepEqual(startseiteFuer(inhalt, { ki: false, datenschutzSeite: false }).einstieg, { bild });
  assert.equal(startseiteFuer({ hintergrund: [] } as unknown as Startseite, { ki: false, datenschutzSeite: false }).einstieg, undefined);
});

test("sections without content for the current AI state are hidden", () => {
  const inhalt = VOLL as unknown as Startseite;
  const ohne = startseiteFuer(inhalt, { ki: false, datenschutzSeite: false });
  assert.deepEqual(ohne.ablauf, { titel: "So geht es", text: undefined, schritte: ablaufSchritte(false) });
  assert.deepEqual(ohne.hintergrund, [{ titel: "Grenzen", text: "Ohne Beratung." }, { titel: "Entstehung", text: "Gemeinsam entwickelt." }]);
  assert.deepEqual(ohne.vertrauen?.karten.map((k) => k.titel), ["Standort"]);

  const mit = startseiteFuer(inhalt, { ki: true, datenschutzSeite: false });
  assert.equal(mit.ablauf?.text, "Mit **KI**.");
  assert.deepEqual(mit.hintergrund.map((h) => h.text), ["Die KI nutzt eine Wissensbasis.", "KI kann irren.", "Gemeinsam entwickelt."]);
  assert.equal(mit.vertrauen?.karten.length, 2);
  assert.equal(mit.kontakt?.text, undefined);
  assert.equal(mit.kontakt?.links.length, 1);

  const leer = startseiteFuer({
    hintergrund: [],
    vertrauen: { titel: "V", karten: [{ symbol: "schild", titel: "Nur mit KI", text: { mitKi: "A" } }] },
    datenschutz: { titel: "D", text: { mitKi: "A" } },
    stimmen: { titel: "S", zitate: [], referenzen: [] },
    betreiber: { titel: "B", text: { ohneKi: "A" } },
    kontakt: { titel: "K", links: [] },
  }, { ki: false, datenschutzSeite: true });
  assert.deepEqual(leer, { hintergrund: [], betreiber: { titel: "B", text: "A", link: undefined } });

  const nurKommentar = startseiteFuer({
    hintergrund: [{ titel: "H", text: "<!-- TODO -->" }],
    kontakt: { titel: "K", text: "<!-- TODO --> <br>", links: [] },
  }, { ki: false, datenschutzSeite: false });
  assert.deepEqual(nurKommentar, { hintergrund: [] });

  const autolinks = startseiteFuer({
    hintergrund: [{ titel: "H", text: "<https://example.org>" }],
    kontakt: { titel: "K", text: "<kontakt@example.org>", links: [] },
  }, { ki: false, datenschutzSeite: false });
  assert.equal(autolinks.hintergrund.length, 1);
  assert.equal(autolinks.kontakt?.text, "<kontakt@example.org>");
});

test("the privacy summary links to the privacy page only when it has text", (t) => {
  const datei = JSON.stringify({ datenschutz: { titel: "Datenschutz", text: "Kurz." } });
  inhalte(t, { "startseite.json": datei });
  assert.equal(leseStartseite(false).datenschutz?.seite, false);
  inhalte(t, { "startseite.json": datei, "datenschutz.md": " \n" });
  assert.equal(leseStartseite(false).datenschutz?.seite, false);
  inhalte(t, { "startseite.json": datei, "datenschutz.md": "# Datenschutzerklärung" });
  assert.equal(leseStartseite(false).datenschutz?.seite, true);
});

test("operator Markdown keeps text, lists and safe links and drops everything else", () => {
  const html = renderToStaticMarkup(createElement(InhaltText, {
    text: [
      "# Überschrift",
      "Text mit **Betonung** <script>alert(1)</script> und <b onclick=\"x()\">HTML</b>.",
      "- [Website](https://example.org)\n- [Mail](mailto:a@example.org)",
      "[Skript](javascript:alert(1)) [Unsicher](http://example.org) [Relativ](/check) ![Bild](https://example.org/b.png)",
    ].join("\n\n"),
  }));
  assert.ok(html.includes("Überschrift") && !html.includes("<h1"), html);
  assert.ok(html.includes("<strong>Betonung</strong>"), html);
  for (const verboten of ["<script", "alert(1)</", "onclick", "<b>", "<img", "javascript:", "http://example.org", "href=\"/check\""]) {
    assert.ok(!html.includes(verboten), `${verboten} in ${html}`);
  }
  assert.ok(html.includes("<li><a href=\"https://example.org\" target=\"_blank\" rel=\"noopener noreferrer\">Website</a></li>"), html);
  assert.ok(html.includes("<a href=\"mailto:a@example.org\">Mail</a>"), html);
  assert.ok(html.includes("Skript") && html.includes("Unsicher") && html.includes("Relativ"), html);
});

test("trust cards fill balanced rows of at most four", () => {
  // Five cards: three and two, not four and one; seven: four and three.
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(kartenSpalten), [1, 2, 3, 4, 3, 3, 4, 4]);
});
