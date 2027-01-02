# Development

## Local setup

Use Node.js 22, matching `.nvmrc`, `package.json`, and the Dockerfile.

```bash
nvm use
npm ci
npm run dev
```

The development server runs at [localhost:3000](http://localhost:3000).
`./start.sh` starts the same server from the repository directory. For a
different port, use `npm run dev -- --port 3001`.

No environment file is required. To enable advice, copy
[.env.local.example](../.env.local.example) to `.env.local`, then set
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `MISTRAL_API_KEY` and `AI_MODEL`. The server logs
`KI aktiv: …` at start, or which settings are missing. Restart the server after
changing these settings. Keep credentials out of Git.

## Member accounts locally

Start PostgreSQL in Docker and print sign-in codes to the server log instead of
sending email:

```bash
docker run -d --name kompass-pg -e POSTGRES_PASSWORD=kompass -e POSTGRES_DB=kompass \
  -p 127.0.0.1:5432:5432 postgres:17-alpine
```

Add to `.env.local`:

```bash
DATABASE_URL=postgres://postgres:kompass@127.0.0.1:5432/kompass
BETTER_AUTH_SECRET=local-development-secret-at-least-32-chars
KONTO_MAIL_KONSOLE=1
ADMIN_EMAILS=you@example.org
```

`npm run dev` applies migrations at start. `KONTO_MAIL_KONSOLE` only works
outside production; `BETTER_AUTH_URL` defaults to `http://localhost:3000` there.

After changing [schema.ts](../src/lib/db/schema.ts), generate and commit a
migration with `npx drizzle-kit generate --name <change>`. Do not edit applied
migrations.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm test` | All module and route tests through `tsx --test` |
| `npx tsc --noEmit --incremental false` | Type check without emitting files or an incremental cache |
| `npm run build` | Production build and TypeScript validation |
| `npm start` | Start an existing production build from the repository |
| `npm run check` | Lint with no warnings, type check, tests, and production build |
| `npm run typecheck` | Type check without output or incremental cache |
| `npm run lint` | ESLint with the Next.js core web vitals and TypeScript flat configs |

ESLint uses [eslint.config.mjs](../eslint.config.mjs). Run
`npm run check` before requesting review; warnings fail this gate. The build
checks TypeScript but does not run ESLint. CI runs those steps separately and
also runs a redacted Gitleaks history scan and `npm audit --omit=dev`.
See [dependency maintenance](dependencies.md) for supported tool versions and
remaining upstream tooling advisories.

Fonts are committed under `src/app/fonts/` and loaded with `next/font/local`, so
builds need no access to Google. Package installation needs registry access.
Neither operation needs an AI key.
Use the [Docker deployment procedure](deployment.md#build-and-run-with-docker)
to validate the standalone production artifact.

## Tests

Tests use Node's built-in test runner with `tsx`; there is no browser test suite.

| File | Coverage |
| --- | --- |
| [check-uebersicht.test.ts](../tests/check-uebersicht.test.ts) | Progress by topic and radar values for partial, tied and complete results |
| [reifegrad.test.ts](../tests/reifegrad.test.ts) | Answer validation, scores, cutoffs, skips, and evidence |
| [massnahmenkatalog.test.ts](../tests/massnahmenkatalog.test.ts) | Catalogue acceptance, grouping, and export |
| [beratung.test.ts](../tests/beratung.test.ts) | Conversation flow, follow-ups and streamed reply display, failures, cancellation, and stale replies |
| [chat-eingabe.test.ts](../tests/chat-eingabe.test.ts) | Chat input keys: Enter sends, Shift+Enter breaks the line, text composition (IME) never sends |
| [advice-routes.test.ts](../tests/advice-routes.test.ts) | Real route handlers and SDK requests against a loopback model endpoint, full content loading from both Markdown files in `inhalte/`, the reply protocol, provider slot release on every path, and browser payloads |
| [inhalte.test.ts](../tests/inhalte.test.ts) | Content folder, reply protocol, operator settings, defaults, and product name in emails |
| [startseite.test.ts](../tests/startseite.test.ts) | Home page sections: example content, missing and invalid files, AI variants, hidden sections, privacy link, step graphic, and Markdown sanitizing |
| [bewertung.test.ts](../tests/bewertung.test.ts) | Saved assessment validation, recomputed overview, comparison, and the questionnaire version fingerprint |
| [bewertung-speicher.test.ts](../tests/bewertung-speicher.test.ts) | Auto-save against an in-memory server: debounce and order, lost replies, conflicts, retries, relinking after reload, create-once, and the account and storage limits |
| [sitzungsspeicher.test.ts](../tests/sitzungsspeicher.test.ts) | Legacy tab-state recovery and migration without losing valid answers or conversation |
| [konten.test.ts](../tests/konten.test.ts) | Code sign-in through Better Auth, session length, per-address code limits per 10 minutes and per day, deletion codes, restore window, removal, and the MailerSend payload |
| [anmelde-geraet.test.ts](../tests/anmelde-geraet.test.ts) | A stranger using up codes, replacing the pending one or spending its attempts does not lock out a known browser; parallel guessing; forged proofs; equal answers with and without an account |
| [fortschritt.test.ts](../tests/fortschritt.test.ts) | Owner checks, selection bounds, concurrent edits, catalogue refreshes and advice scope |
| [konto-routes.test.ts](../tests/konto-routes.test.ts) | Ownership checks, origin checks, account and admin routes, admin re-sign-in, overview lists, storage budget, assessment limit under parallel saves, save rate limit, disabled accounts, and AI rate limits |
| [anfragen.test.ts](../tests/anfragen.test.ts) | Streamed body limits, request schemas, proxy trust, IPv6 /64 identities, exact origins, limiter cleanup, provider history, concurrency and shared budgets |
| [nutzung.test.ts](../tests/nutzung.test.ts) | Daily aggregates, sign-in split, duration ranges, trend boundaries, input limits and outages |
| [datenschutz.test.ts](../tests/datenschutz.test.ts) | Legal texts read at request time, hidden pages and links without them, sanitized Markdown, privacy notice wording, consent at sign-in per text version, sessions without IP address and user agent |
| [sicherheitsheader.test.ts](../tests/sicherheitsheader.test.ts) | Security headers and Content-Security-Policy in `next.config.js` |

Run one file with `npx tsx --test tests/beratung.test.ts`. The suite supplies
fake credentials and local provider responses where needed. Account tests run
migrations on in-process PGlite and capture emails, so they need no database or
MailerSend. The suite makes no external model or email calls and does not
validate the quality of live model output.

## Manual checks

For home page changes, open `/` at desktop width and at 360 and 430 pixels:
once with the example content and once with `KOMPASS_INHALTE_DIR` pointing at
an empty folder (only the start remains), each with and without AI settings.
Nothing may scroll sideways, AI may only appear with AI settings, and Tab must
reach every link with a visible focus ring.

For assessment or UI changes, check the affected flow on desktop and a narrow
viewport. At 360 to 430 pixels nothing may scroll sideways, form fields need at
least 16 px text (iOS Safari zooms into smaller ones), and every step and
question opens at the top:

1. Open `/check` with no keys. Enter a municipality, answer some questions, skip
   others, and inspect the score and completeness information. Select a
   zero-point answer on the last question, then skip it. The skipped count
   must include it and its points must be absent from the denominator.
   Check the live topic counts when going back and after reloading. Compare the
   radar and lowest scores on screen and in the result and full report PDFs.
   Leave one topic empty and confirm it shows a dash instead of zero.
   Skip all 15 questions, reload on the context screen and resume. All skips
   should remain until the user answers a question or starts a new assessment.
2. Return to the questions, change an answer, and inspect the updated result.
   With AI enabled, confirm new explanations and catalogue requests use the new
   answers, the existing conversation remains, and no second introduction is sent.
   Reload while on the questions and confirm the tab still resumes correctly.
   Use a loopback provider for automated browser checks; never use a real key.
3. Focus the municipality combobox by its label. Type a name, use ArrowDown,
   ArrowUp, Enter and Escape, and check its listbox/active-option relationships.
4. With advice enabled, check category explanations, the first conversation
   reply, follow-up choices, and catalogue refresh and PDF export.
5. Confirm that returning to the conversation preserves it without another
   introduction. Pin a measure, reload, and request a change via the catalogue
   feedback action. The pinned card, including sources, stays unchanged.
   Unpin it and refresh again. A failed refresh should leave the accepted catalogue visible.

With [accounts enabled](#member-accounts-locally):

6. Signed out, finish an assessment, choose "Anmelden und speichern", sign in with the code
   from the log, and confirm `/check` shows "Gespeichert". Change an answer and
   confirm `/konto` reflects it.
7. Select a measure in the catalogue, save its status and a note and reload.
   Refresh the catalogue and check that a changed suggestion does not inherit
   the selection. Edit the original in “Mein Bereich”. Verify with the loopback
   provider that subsequent advice gets the title and status only.
   Start a new assessment from `/konto`; the context is pre-filled from the
   profile. Compare two assessments. Open, reload, and delete one.
8. Sign out and confirm `/check` starts empty. As an admin, open `/admin`, view
   an assessment, and mark an account for deletion; sign in as that member and
   restore it. Delete an account with the emailed code.
9. With `KONTO_EINWILLIGUNG=1`, `/anmelden` asks for consent before sending a
   code. Change a legal text, then sign in from a page opened before the change:
   the sign-in asks to reload and consent to the new version.

Privacy notices and legal pages, with and without AI settings:

10. On `/` and the first step of `/check`, the notice names the provider only
    with AI enabled and links to the privacy policy only when
    `inhalte/datenschutz.md` exists. In the browser's network panel, no AI
    request leaves before the results page or an explicit start of direct advice.
    Configure two loopback providers and public location labels. Check both choices
    and “Ohne KI” in new, reloaded and saved assessments. Cancel a switch and
    verify that the recipient stays unchanged. Confirm it during a reply and
    verify that later requests include the new ID and old chunks stay hidden.
    With AI off, return to an existing conversation from the questionnaire
    and results and export its catalogue as a PDF. Scoring and navigation
    work without sending any advice requests.
11. `/datenschutz` and `/nutzungsbedingungen` render the content files. Point
    `KOMPASS_INHALTE_DIR` at a folder without them: both answer 404 and the
    footer and `/anmelden` links disappear.
12. With AI enabled, enter only a municipality and choose “Direkt zur Beratung”.
    Check the opening question, reply and export the catalogue. It should contain
    no assessment results. Reload, open “Zum Fragebogen”, answer one question
    and return to advice. Check that the conversation remains and the next
    catalogue uses the new answer.

Live AI checks use the configured provider accounts. Use the automated deferred
adapter tests for advice failure and stale-response scenarios.

13. On desktop and a narrow screen, open a measure from the timeline. Request
    a plan with team size, then a draft. Edit the Word and Excel downloads and
    check the plan in the PDF. Refresh, reload, and confirm the draft downloads
    again without another AI request.
14. In the member area, schedule, change and cancel a reminder. Start a repeat,
    verify empty answers, then compare results and check that started and
    completed measures appear in their topics. Use captured mail in
    [wiederholung.test.ts](../tests/wiederholung.test.ts) to test due delivery.

15. Use a loopback provider on desktop and a phone viewport. Request a
    Markdown table and each supported comparison. Check scrolling, labels
    and omitted values for missing data. Attach PDF, DOCX and text samples,
    try an unreadable file and inspect chat and catalogue requests. Check
    tab and member saves, removal, provider changes and reload.
16. Create both organisation modes, invite a second account using captured
    mail and join. Share a result, edit the original, verify the admin view
    and withdraw. In anonymous mode check two and three members, then leave
    and check that the aggregate disappears. Change it to named mode and check
    that no earlier contribution appears.
17. Prepare details and two units, open a unit's link signed out, join and
    start the check from the organisation page. Check the mode, the prepared
    details and the municipality on the first step.
18. As the admin, check participation per unit in both modes and send a reminder.
    In anonymous mode units with one or two members are only listed by name. Only members
    without a share and open invitations receive the mail.
19. Follow "Gemeinsamen Bericht erstellen" in both modes on desktop and a phone
    viewport. Filter, create the report, compare its numbers with the shares, draft the
    text with a loopback provider and save the PDF. Anonymous mode offers only units.

## Editing content

Edit the start text of the landing page in [src/app/page.tsx](../src/app/page.tsx),
assessment UI copy in [check.tsx](../src/components/check/check.tsx), and questions in
[reifegrad-model.ts](../src/lib/reifegrad-model.ts). The sections below the start
come from [startseite.json](content.md#startseitejson); only the step graphic's
wording lives in [startseite.ts](../src/lib/startseite.ts). Keep user-facing language
German. Styling combines Tailwind classes, global CSS, and inline styles in the
larger page components.

Advice texts, product name, footer, home page sections, privacy policy, terms
and logos are
[operator content](content.md). The files in `inhalte/` are neutral examples;
keep real deployments' content out of this repository. See
[AI content](ai/README.md) for the prompt. Keep the Markdown files in German and
developer explanations in English under `docs/`. The privacy notice wording is
code, in [datenschutz-hinweis.tsx](../src/components/datenschutz-hinweis.tsx);
update [data storage and privacy](privacy.md) when what the app stores or sends changes.

Municipality data combine three official `.xlsx` downloads, matched by the
official municipality key:

| Source | Publisher | Updated | Last used (checked 2026-11-05) |
| --- | --- | --- | --- |
| [Municipality directory](https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/_inhalt.html), "Gemeinden in Deutschland nach Fläche, Bevölkerung und Postleitzahl" | Destatis | Quarterly | Territory 30.09.2026, population 31.12.2025 |
| [Integrated municipal debt](https://www.destatis.de/DE/Themen/Staat/Oeffentliche-Finanzen/Schulden-Finanzvermoegen/_inhalt.html), "Integrierte Schulden der Gemeinden und Gemeindeverbände", table volume | Destatis | Yearly (autumn) | 31.12.2025 |
| [Municipal employment data](https://statistik.arbeitsagentur.de/DE/Navigation/Footer/Top-Produkte/Gemeindedaten-sozialversicherungspflichtig-Beschaeftigter-Nav.html), "Gemeindedaten der sozialversicherungspflichtig Beschäftigten nach Wohn- und Arbeitsort" | Bundesagentur für Arbeit | Yearly | 30.06.2025 |

The script uses only the Python standard library:

```bash
python3 -I scripts/kommunen-aktualisieren.py path/to/AuszugGV.xlsx --schulden path/to/integrierte-schulden-tabellenband.xlsx --beschaeftigung path/to/gemband-dlk.xlsx
```

It rewrites both files in `src/data/`, prints how many municipalities each
source covers, and stops if a format changed or two municipalities cannot be
told apart. City states have no debt figures in the debt table. Then run
`npx tsx --test tests/kommunaldaten.test.ts`. Both publishers allow reuse with
attribution; the advice prompt names each source and date.

Refresh the municipality-to-OParl mapping occasionally, after the
municipality data (it only keeps valid municipality keys). It queries the OParl
endpoint directory, each listed council information system, and Wikidata:

```bash
python3 -I scripts/oparl-aktualisieren.py
```

It rewrites `src/data/oparl-koerperschaften.json` and lists systems it could
not reach.

Refresh the structure data from the
[Wegweiser Kommune](https://www.wegweiser-kommune.de/open-data) (Bertelsmann
Stiftung, CC0; checked 2026-11-05, latest actual values 2023, broadband 2022,
projection to 2040) about once a year:

```bash
python3 -I scripts/wegweiser-aktualisieren.py
```

It queries the REST interface (at most 100 regions per request, about 70
requests) and rewrites `src/data/kommunen-wegweiser.json`. It stops if the year
axis or the number of regions looks wrong. Then run
`npx tsx --test tests/kommunaldaten.test.ts`.

Run `npx tsx --test tests/advice-routes.test.ts` after changing runtime AI content.
For file moves, also update the shared reader, Dockerfile, and links, then build
the image and run the [packaging check](deployment.md#verify-packaged-content).
Developer documentation edits need checks of links, paths, commands, and code
consistency; they do not require another application build.
