# Operator content

Everything an operator usually wants to change lives in two folders, so the same
image serves any organization. The repository contains neutral examples.

| File | Purpose |
| --- | --- |
| `inhalte/system-prompt.md` | Instructions for the advice model, in German |
| `inhalte/knowledge-base.md` | Examples and references for recommendations, in German |
| `inhalte/katalog-quellen.json` | Optional list of dated sources for individual catalogue measures |
| `inhalte/pruefhinweise.json` | Optional check notes: whom to ask before a measure starts |
| `inhalte/betreiber.json` | Product name and start page footer |
| `inhalte/datenschutz.md` | Privacy policy at `/datenschutz`, in German; optional |
| `inhalte/nutzungsbedingungen.md` | Terms of use at `/nutzungsbedingungen`, in German; optional |
| `inhalte/startseite.json` | Home page sections below the start: how it works, background, trust cards, privacy summary, testimonials, operator and contact |
| `public/marke/logo-hell.svg` | Logo on dark backgrounds (website header) |
| `public/marke/logo-dunkel.svg` | Logo on white (PDF export) |
| `public/marke/icon.svg` | Browser icon |

Both logos need a viewBox ratio of 856:384; the PDF draws them at that ratio.
Brand colors, the start text above "Zum Check", the step graphic and the
questionnaire are part of the code.

## katalog-quellen.json

The [example list](../inhalte/katalog-quellen.json) uses public sources. Replace
it with up to 100 entries. Give each a descriptive German title that names the
topic and, where relevant, the municipality or region.

| Field | Rule |
| --- | --- |
| `art` | `Projekt`, `Programm` (including policy documents), `Förderung` or `Partner` |
| `titel` | One line, 1 to 200 characters, without control characters or angle brackets |
| `url` | Unique HTTPS link to a public domain, up to 1,000 characters, without credentials or a custom port |
| `datum` | Date you checked the source, in `YYYY-MM-DD` format, no future dates |

Check that each link works and covers the stated topic. Review funding deadlines
and eligibility regularly. Only include public information. Every catalogue
request sends the list to the provider. The app never visits the links to test
them. A missing file or `[]` supplies no entries. Invalid JSON, an unknown field,
or one invalid entry disables the whole list and triggers a warning at startup.

All providers prefer these entries. Anthropic can also search for gaps. The
app adds the link, title and date to each selected reference and says when
there is no match. See [catalogue quality](ai/README.md#catalogue-quality).

## pruefhinweise.json

The [check notes](../inhalte/pruefhinweise.json) say whom to ask before a
measure starts, for example the procurement office or the staff council. The
model only picks the notes that fit a measure. The app adds the text, the
official link and the check date under "Vor dem Start klären". The repository's
list applies to municipalities in all 16 states and can be used as it is; no
lawyer has reviewed it yet.

| Field | Rule |
| --- | --- |
| `id` | Unique, lowercase letters and hyphens |
| `titel` | Short topic, up to 60 characters |
| `wann` | When the note applies, up to 400 characters. Only the model sees it |
| `text` | What to clarify and with whom, up to 600 characters |
| `grundlage` | `titel` and an optional public HTTPS `url` of the official rule |
| `geprueft` | Date you checked the source, in `YYYY-MM-DD` format, no future dates |
| `laender` | Optional. State name to `text`, `grundlage`, `geprueft` and `gueltigBis` |

The state comes from the selected municipality. For districts and free text only
the general text appears. After `gueltigBis` the state line disappears, also from
saved catalogues, and the start log names it. The general text stays, so write
it so that it does not go stale.

Write whom to ask, not what is allowed. Leave out amounts, sections and
deadlines; the link carries them. Check the list each January and July: open
every link, correct the text, then update `geprueft` and `gueltigBis`. A missing
file or `[]` turns the notes off. An invalid entry disables the whole list and
triggers a warning at startup.

## betreiber.json

```json
{
  "name": "Example Compass",
  "fusszeile": [
    {
      "text": "Run by the example association.",
      "link": { "text": "Imprint", "url": "https://example.org/imprint" }
    }
  ],
  "fusszeilenLinks": [
    { "text": "Kontakt", "url": "mailto:kontakt@example.org" }
  ]
}
```

| Field | Rule |
| --- | --- |
| `name` | Required, at most 60 characters. Shown in page titles, logo text, emails and PDFs |
| `fusszeile` | Optional, at most six lines. Each has `text` and an optional `link` |
| `fusszeilenLinks` | Optional, at most four links with `text` and `url`, shown in one row before the links to the privacy policy and terms |
| `link.url`, `fusszeilenLinks[].url` | Must start with `https://` or `mailto:` |

Unknown fields, other link types, or invalid JSON make the file invalid. The app
then uses the name `VerwaltungsKompass` and no footer, and logs the problem at start.

## startseite.json

The sections below "Zum Check" on the home page. Every section is optional;
a section without content is not shown, and with `{}` the home page shows only
the start. The code adds no statements of its own about the operator, privacy,
hosting or certificates: the cards and texts say only what this file says.

```json
{
  "einstieg": {
    "bild": { "src": "/marke/workshop.jpg", "alt": "Workshop des Netzwerks im Freien" }
  },
  "ablauf": {
    "titel": "So funktioniert der Check",
    "text": "Der Check ist eine Selbsteinschätzung."
  },
  "hintergrund": [
    {
      "titel": "Worauf der Check beruht",
      "text": {
        "ohneKi": "Die Fragen folgen einem Reifegradmodell.",
        "mitKi": "Die Fragen folgen einem Reifegradmodell.\n\nDie KI nutzt zusätzlich unsere Wissensbasis."
      }
    },
    { "titel": "Was der Check nicht leistet", "text": "Er ersetzt keine Beratung vor Ort." },
    {
      "titel": "Wer dahintersteht",
      "text": "Ein Netzwerk aus Verwaltungen.",
      "bilder": [{ "src": "/marke/team.jpg", "alt": "Gruppenfoto des Netzwerks" }]
    }
  ],
  "vertrauen": {
    "kennzeichen": "Sicherheit",
    "titel": "Was Ihre IT wissen muss",
    "karten": [
      { "symbol": "server", "titel": "Betrieb", "text": "Wo und von wem die Anwendung betrieben wird." },
      { "symbol": "schloss", "titel": "KI-Anbieter", "text": { "mitKi": "Welcher Anbieter Anfragen verarbeitet und auf welcher Grundlage." } }
    ]
  },
  "datenschutz": { "titel": "Datenschutz in Kürze", "text": "Welche Daten verarbeitet werden." },
  "stimmen": {
    "titel": "Stimmen aus der Praxis",
    "zitate": [{ "zitat": "Ein freigegebenes Zitat.", "name": "Vorname Nachname", "funktion": "Funktion, Kommune" }],
    "referenzen": [{ "name": "Beispielstadt", "url": "https://example.org", "logo": "/marke/referenzen/beispielstadt.svg" }]
  },
  "betreiber": {
    "titel": "Wer den Check betreibt",
    "text": "Eine kurze Vorstellung.",
    "link": { "text": "Mehr über uns", "url": "https://example.org" }
  },
  "kontakt": {
    "titel": "Kontakt",
    "text": "Fragen beantworten wir gern.",
    "links": [{ "text": "E-Mail schreiben", "url": "mailto:kontakt@example.org" }]
  }
}
```

The sections appear in this order:

| Field | Shown as | Hidden when |
| --- | --- | --- |
| `einstieg` | A photo beside the heading at the top of the page, in the brand blue; below the text on narrow screens | Missing |
| `ablauf` | Title, optional text and the step graphic | Missing |
| `hintergrund` | Up to six cards, for example knowledge base, how the tool was developed, its limits; a card with `bilder` spans the whole row and shows its photos beside the text | No card has text for the current AI state |
| `vertrauen` | Optional label, title, and up to eight cards with icon, title and text | No card has text for the current AI state |
| `datenschutz` | Title and text; links to `/datenschutz` when `inhalte/datenschutz.md` has text | Missing, or no text for the current AI state |
| `stimmen` | Up to six quotes with name and optional role; up to twelve references with optional `https://` link and logo | No quotes and no references |
| `betreiber` | Title, text and an optional link | Missing, or no text for the current AI state |
| `kontakt` | Title, optional text and up to four links | Neither text nor links |

Rules:

- **AI variants.** Every `text` is either a string or an object with `mitKi`
  and/or `ohneKi`. The home page shows `mitKi` only when AI is configured and
  `ohneKi` otherwise. A card or section whose required text has no variant for
  the current state is hidden; an optional text is left out. Mention AI only in
  `mitKi` texts, so AI features are not advertised when AI is off.
- **Markdown.** `text` fields accept paragraphs (`\n\n`), `**bold**`,
  `*italic*`, lists and links. HTML is removed; images, headings and other
  elements keep only their text.
- **Links.** `link.url` and `links[].url` must start with `https://` or
  `mailto:`, as in `betreiber.json`. Markdown links with other targets are shown
  as plain text. Reference links must start with `https://`.
- **Icons.** `symbol` is one of `schloss` (lock), `schild` (shield), `server`,
  `gebaeude` (public building), `personen` (people), `ort` (map pin),
  `dokument` (document), `haken` (check mark), `quellcode` (source code) and
  `europa` (ring of stars). Up to eight cards fill balanced rows of at most
  four: five cards make rows of three and two.
- **Photos.** A `hintergrund` card takes up to two `bilder`, each with `src`
  (a path below `/marke/`, as for reference logos) and `alt`, a German
  description of up to 200 characters. Photos are cropped to 4:3 (one photo:
  16:9), so keep the subject in the middle. About 1000 pixels wide is enough.
  The `einstieg` photo works the same way. It is shown in grey tones over the
  page's blue and cropped to the column height (16:10 on narrow screens); about
  1400 pixels wide is enough.
- **Reference logos.** `logo` is a path below `/marke/` ending in `.svg`, `.png`,
  `.webp`, `.jpg` or `.jpeg`. Put the file into `public/marke/` (or the mounted
  `marke/` folder). Logos are shown on a white tile, 36 pixels high.
- **Approval.** Only publish quotes, names, references and logos with the
  approval of the people and organizations named.
- **Lengths.** Titles up to 120 characters, including the titles of
  `hintergrund` cards, whose texts take up to 3000. Trust cards take titles up to
  80 and texts up to 400. Other section texts take up to 3000 (`ablauf` and
  `kontakt` up to 1500), quotes up to 600.

The step graphic is part of the code. It takes the number of questions,
categories and maturity levels from the questionnaire and shows the AI step only
when AI is configured. A short scroll animation plays only in browsers that
support scroll-driven animations and when the visitor has not asked for reduced
motion; otherwise the same steps are shown without motion.

Unknown fields, invalid icons or links, or invalid JSON make the whole file
invalid. The home page then shows only the start, and the server logs
`Startseite: startseite.json in <folder> …` at start with the first problems
found. A missing file is reported the same way; use `{}` to show no sections
without a warning.

## Privacy policy and terms

`datenschutz.md` and `nutzungsbedingungen.md` are Markdown pages, read on each
request. The start page footer and `/anmelden` link to each existing text; the
privacy notices on the start page and in `/check` link to the privacy policy.
A missing or blank file makes its page answer 404 and hides its links; the
start log names it. The repository's files are marked placeholders, so replace
both before publishing, or remove them from your content folder.

The pages render headings, paragraphs, lists, emphasis, quotes, rules, code and
links; GitHub-style tables are not supported. Raw HTML and images are dropped. Links keep only `https:`, `mailto:` and
`tel:` targets, paths on the site and anchors; external links open in a new tab.

With [`KONTO_EINWILLIGUNG=1`](deployment.md#runtime-configuration), signing in
needs consent to the existing texts, and the consent is stored with a version
derived from the files' contents. Any edit, even whitespace, creates a new
version, and members confirm it at their next sign-in. See
[consent at sign-in](privacy.md#consent-at-sign-in) and the
[data inventory](privacy.md) for writing the policy.

## Use your own content

The files are read on each request, as the `node` user (UID 1000). Set
`KOMPASS_INHALTE_DIR` to read another folder than `inhalte/` in the working
directory.

Build your own image on top of the published one. Pin a
[release](deployment.md#releases) you tested:

```dockerfile
FROM ghcr.io/projecttogether/verwaltungskompass:X.Y.Z@sha256:<digest>
COPY --chown=node:node inhalte/ ./inhalte/
COPY --chown=node:node marke/ ./public/marke/
```

Or mount the folders:

```bash
docker run --rm --init --publish 127.0.0.1:3000:3000 \
  --volume "$PWD/inhalte:/app/inhalte:ro" \
  --volume "$PWD/marke:/app/public/marke:ro" \
  ghcr.io/projecttogether/verwaltungskompass:main
```

A mount replaces the whole folder, so include every file. At start the server
logs `Inhalte: /app/inhalte (<name>).`, or `Inhalte unvollständig …` with the
files it could not use. An unreadable prompt file counts as empty: the
assessment keeps working, but advice loses that text. Check the log after every
content change.

The reply protocol is part of the code
([beratung-protokoll.ts](../src/lib/beratung-protokoll.ts)) and is always sent
between the two Markdown files. Operator content does not need to describe it and
must not contradict it. See [AI content](ai/README.md).

The protocol describes the catalogue beside the chat, the structure of the first
reply, when the model may ask questions, and when examples need a municipality of
similar size. Leave these to the protocol: an instruction to ask about the role
first, or to add an example to every measure, contradicts it. Keep lists of
measures out of the chat, as in `inhalte/system-prompt.md`.

## Before you publish a deployment

- Replace `datenschutz.md` and `nutzungsbedingungen.md` with reviewed texts
  ([data inventory](privacy.md)), and add your imprint, for example as a footer link.
- Check every statement in `startseite.json`, especially trust cards about
  hosting, certificates or data processing. The code makes no such claims.
- Publish testimonials, references and logos only with the approval of those
  named.
- Only publish texts you have the rights to. The whole prompt can be extracted
  by users of the chat, so it must not contain confidential information.
- Use your own name and logos; see [TRADEMARKS.md](../TRADEMARKS.md).
