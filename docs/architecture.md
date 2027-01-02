# Architecture and domain rules

VerwaltungsKompass is one Next.js application. App Router pages render the
landing page and assessment. Browser components own presentation;
modules in `src/lib/` own domain rules. Route handlers connect those modules to
the configured AI provider (Anthropic, OpenAI or Mistral) and, when member accounts are
configured, to PostgreSQL. There is no
job queue; a timer in the server process removes expired accounts.

## Module map

| Module | Responsibility |
| --- | --- |
| [reifegrad-model.ts](../src/lib/reifegrad-model.ts) | Questionnaire, categories, scoring, input validation, and evidence formatting |
| [beratung.ts](../src/lib/beratung.ts) | Conversation state, explanations, follow-up parsing, continuation of incomplete replies, and catalogue request ordering |
| [organisation.ts](../src/lib/organisation.ts), [organisationen.ts](../src/lib/organisationen.ts) | Invitations, membership, visibility mode and snapshot access |
| [anonyme-auswertung.ts](../src/lib/anonyme-auswertung.ts) | The only path from anonymous contributions to numbers: fixed groups and their means |
| [bericht.ts](../src/lib/bericht.ts) | Combined report of an organisation: selection, computed values, AI input and reply validation |
| [dokumente.ts](../src/lib/dokumente.ts), [dokument-lesen.ts](../src/components/check/dokument-lesen.ts) | Advice attachment limits and browser extraction |
| [beratung-http.ts](../src/lib/beratung-http.ts) | Browser transport for the advice endpoints and the end of the chat stream |
| [massnahmenkatalog.ts](../src/lib/massnahmenkatalog.ts) | Catalogue acceptance, metadata, grouping, and Markdown export |
| [katalog-quellen.ts](../src/lib/katalog-quellen.ts) | Catalogue source validation, matching against request data and labels shared by display and exports |
| [katalog-listen.ts](../src/lib/katalog-listen.ts) | Sources and check notes of one catalogue or report request: the same lists in the prompt and for the reply |
| [pruefhinweise.ts](../src/lib/pruefhinweise.ts) | Check notes: validation, selection by ID and state, expiry of state lines, labels shared by display and exports |
| [ai-config.ts](../src/lib/ai-config.ts) | AI provider, model and effort from the environment; request-time availability |
| [ki-anfrage.ts](../src/lib/ki-anfrage.ts) | Fixed order of every advice request (settings, budget, body, provider slot, provider call, response), slot release on every path, advice prompt first, no web search, conversation cache or logged provider errors with documents |
| [ki-anbieter.ts](../src/lib/ki-anbieter.ts) | Anthropic, OpenAI and Mistral calls, prompt caching of the shared advice prompt, token usage log |
| [inhalte.ts](../src/lib/inhalte.ts) | Operator content: folder, prompt files, product name and footer, privacy policy and terms with their consent version, start log |
| [fusszeile.tsx](../src/components/fusszeile.tsx), [rechtstext.tsx](../src/components/rechtstext.tsx) | Footer with operator lines, operator links and legal links; sanitized rendering of `/datenschutz` and `/nutzungsbedingungen` |
| [datenschutz-hinweis.tsx](../src/components/datenschutz-hinweis.tsx) | Privacy notice on the start page, in `/check` before the first AI request, and under the chat input |
| [startseite.ts](../src/lib/startseite.ts) | Home page sections from `startseite.json`: validation, AI variants, hidden sections, step graphic, start log |
| [beratung-prompt.ts](../src/lib/beratung-prompt.ts) | Advice prompt: operator instructions, reply protocol, operator reference material |
| [beratung-protokoll.ts](../src/lib/beratung-protokoll.ts) | The reply protocol the model must follow, as part of the code |
| [kommunen.ts](../src/lib/kommunen.ts) | Municipality display text, shared by the picker and the server lookup |
| [kommunaldaten.ts](../src/lib/kommunaldaten.ts) | Official municipal base data and Wegweiser Kommune structure data lookup, administrations of similar size, and their advice prompt sections |
| [kommunalpolitik.ts](../src/lib/kommunalpolitik.ts) | Mayor (Wikidata) and recent council papers (OParl): background loading, shared cache, prompt section |
| [websuche.ts](../src/lib/websuche.ts) | Web search tool settings, search instructions, and the cited-source list for chat |
| [use-beratung.ts](../src/components/check/use-beratung.ts) | React subscription and the temporary catalogue update indicator |
| [bewertung.ts](../src/lib/bewertung.ts) | Saved assessment format and validation, overview, and comparison |
| [ki-limit.ts](../src/lib/ki-limit.ts) | Per-account, client and process-wide AI budgets and provider concurrency |
| [limiter.ts](../src/lib/limiter.ts) | Fixed-window counters in memory; refuse new identities when full; expired entries removed within a minute |
| [proxy.ts](../src/lib/proxy.ts) | Explicit trusted proxy IP header and canonical client identity (IPv6 per /64) |
| [anfrage.ts](../src/lib/anfrage.ts) | Streaming body-byte limits before parsing |
| [beratung-anfrage.ts](../src/lib/beratung-anfrage.ts) | Bounded advice request schemas |
| [ki-verlauf.ts](../src/lib/ki-verlauf.ts) | Bounded recent provider history, separate from saved conversation |
| [protokoll.ts](../src/lib/protokoll.ts) | Removes the values of failed database queries from everything written to the log, also by libraries |
| [konto-config.ts](../src/lib/konto-config.ts) | Request-time account availability from optional settings |
| [konto-dienste.ts](../src/lib/konto-dienste.ts) | Wires auth, database, and mail from settings; test override; session lookup |
| [auth.ts](../src/lib/auth.ts) | Better Auth with email one-time codes and 30-day rolling sessions |
| [konten.ts](../src/lib/konten.ts) | Profile, deletion codes, the 30-day restore window, and final removal |
| [bewertungen.ts](../src/lib/bewertungen.ts) | Saved assessments, always scoped to the owning user |
| [fortschritt.ts](../src/lib/fortschritt.ts) | Selection identity, progress fields and limits |
| [beratung-grundlage.ts](../src/lib/beratung-grundlage.ts) | What chat and catalogue requests share: municipal section, and prepared details, measure status (owner and context checks) and documents as data, each with the instruction to treat it as such |
| [admin.ts](../src/lib/admin.ts) | Admin read models and assessment removal |
| [nutzung.ts](../src/lib/nutzung.ts), [nutzungsstatistik.ts](../src/lib/nutzungsstatistik.ts) | Fixed usage events, duration ranges, daily counters and [admin trends](privacy.md#daily-usage-counts) |
| [sitzungsspeicher.ts](../src/components/check/sitzungsspeicher.ts) | Tab state in `sessionStorage`, including the previous format |
| [bewertung-speicher.ts](../src/lib/bewertung-speicher.ts) | Creating and auto-saving a member's assessment: debounce, revisions, conflicts, retries |
| [use-bewertung-speicher.ts](../src/components/check/use-bewertung-speicher.ts) | React binding for auto-save: current state, page visibility, status |

## Assessment and scoring

The assessment collects a required municipality name and optional department and
role. Its context, question, result, and chat views are phases of `/check`, not
separate URLs. All question wording and answer options live in
`reifegrad-model.ts`.

| Category ID | English meaning | Questions | Full maximum |
| --- | --- | --- | --- |
| `strategie` | Strategy and outcomes | `f1` to `f3` | 12 |
| `fuehrung` | Leadership and culture | `f4` to `f6` | 12 |
| `personal` | Staff | `f7` to `f8` | 8 |
| `digitalisierung` | Citizen-centered services | `f9` to `f12` | 16 |
| `kooperation` | Openness, cooperation, and democracy | `f13` to `f15` | 12 |

Each question has five options with values zero through four. The live progress
panel groups questions by topic. The optional `uebersprungen` list distinguishes
explicit skips from open questions after going back or resuming a saved check.
Older assessments infer skips from missing answers before the current question
or across the whole questionnaire after completion.

Only the answer map determines the score. Skipping clears an earlier selection before computing
the result or requesting explanations, including on the last question. Skips contribute neither earned points nor possible
points. Overall and category percentages are rounded to the nearest integer.
The calculation uses zero for an empty denominator. With no answers there
is no assessment result. Overviews return null for score and level, and the
catalogue PDF omits the results and questionnaire. A zero-point answer still
counts as an answer.

The results page and both reports share the [radar data](../src/components/check/radar-daten.ts).
The chart marks the lowest percentage, including ties, when scores differ.
Topics without answers have no point and prevent the chart from closing.
A zero-point answer puts a point at the centre.

Maturity levels use absolute total points:

| Points | Level | English description |
| --- | --- | --- |
| 0 to 10 | 1 | Broad and urgent need for change |
| 11 to 22 | 2 | Broad need for action with identifiable starting points |
| 23 to 34 | 3 | Need to establish systematic practice |
| 35 to 45 | 4 | Advanced administration with specific areas for improvement |
| 46 to 60 | 5 | Highly developed administration that can serve as an example |

These cutoffs stay fixed when questions are skipped. Answering only `f1` with
four points gives 100 percent of four possible points and level 1. The model
includes completeness information and exact selected options in its evidence.

`leseReifegrad` validates incoming answer maps. Unknown question IDs, noninteger
values, and values outside zero to four fail validation. Advice routes derive
scores and evidence from those answers instead of trusting submitted totals or
question definitions.

## Advice and action catalogue

The server exposes only the configured provider IDs, names and location labels.
The first available option is the default for new assessments. The tab and
saved assessment store `kiAnbieter` (an ID, or `null` for “Ohne KI”).
[ki-auswahl.ts](../src/lib/ki-auswahl.ts) pauses AI for old or unavailable
choices. [The selector](../src/components/check/ki-auswahl.tsx) confirms a
new recipient before an immediate request or sharing previous advice.
On a switch, the advice revision invalidates pending requests and explanations.
The conversation and last accepted catalogue remain available. A pending
user message can resume, without generating a second introduction.
[The transport](../src/lib/beratung-http.ts) sends the selected ID as a header
so provider validation still precedes budget and body handling.

Setting an assessment context cancels earlier work, clears advice state, and
requests explanations for categories with answered questions when AI is enabled.
With answers, advice starts the introduction and first catalogue in parallel.
Without answers, “Direkt zur Beratung” opens the chat from the context step.
The first catalogue waits for the user's response and a complete advice reply
so it can draw on the conversation. The user can open the questionnaire at
any time and return to the conversation after any question.
Later messages cancel a catalogue built from an older
conversation and request a new one after the reply. Returning to an existing
conversation does not send another introduction. When answers or context change,
`aktualisiereKontext` cancels obsolete work, retains the conversation, discards
its old derived output and reloads explanations and any started catalogue with
the new evidence. An unchanged context resumes missing cancelled output without
starting the conversation again.

Entering or restoring the chat resumes an unanswered user turn after cancellation
without adding another introduction. A completed conversation makes no new chat
request on reentry.

`beratung.ts` owns the committed conversation and coordinates all advice work.
Assessment revisions and catalogue request numbers determine which responses
may publish state. Abort signals reduce unnecessary work, but correctness does
not depend on providers honoring cancellation. Catalogue refreshes wait for an
active chat reply and include the committed conversation and accepted catalogue.
Error messages displayed by the client are excluded from provider history.
The chat asks whether the draft fits. Sending feedback via the catalogue
action queues a refresh after the reply even without the model's update marker.

Chat, catalogue and implementation plan requests get the advice prompt through `ki-anfrage.ts`, which
calls `readAdvicePrompt()` in `beratung-prompt.ts`. It reads `system-prompt.md` and `knowledge-base.md` from the
[content folder](content.md) on each request and puts the reply protocol from
`beratung-protokoll.ts` between them. The routes add their own context and output requirements. These
Markdown files are application assets; nothing in `docs/` is needed at runtime.
An unreadable content file contributes an empty string, so route integration tests
check for the complete file contents in the outgoing provider requests.

Explanations, chat and catalogue requests also add official base data for the selected
municipality through `formatiereKommunaldaten` in `kommunaldaten.ts`. The
server looks up `orgName` by the exact display text that the municipality
picker produces, so a picked municipality resolves to one entry with its
official municipality key (AGS). Free text, such as a district, resolves to
nothing; the prompt then states that no base data exist and forbids invented
figures. The prompt section names the source and data date, and asks the model
to cite them when a recommendation relies on a figure. The client never sends
the figures; `GET /api/kommunaldaten` only shows the user what the advice uses.

The data come from the Destatis municipality directory (municipality type,
district, municipal association, population, area, density, and degree of
urbanisation), the Destatis integrated municipal debt statistics (debt per
capita, change in the year, and the state average), and the Federal Employment
Agency's municipal employment data (employees by place of work and residence,
commuters, establishments). A missing figure is stated as missing in the prompt.
See [development](development.md#editing-content) for the downloads.

Structure data from the Bertelsmann Stiftung's Wegweiser Kommune (CC0) add the
demographic type, population change over five years, median age, the 2040
projection, tax revenue and staff spending per capita, the SGB II rate, and
broadband coverage, each with its year and, where meaningful, the state value.
The prompt also says whether a value is higher than, lower than or about equal
to the state value or state average, so the model does not have to work out the
comparison; models misread such pairs.
The portal has values only for municipalities with at least 5,000 inhabitants
and for municipal associations. A smaller municipality uses its association's
values, matched by the nine-digit regional key `verbandArs`, or else its
district's values without the finance figures; the prompt says which unit the
values describe. `scripts/wegweiser-aktualisieren.py` writes
`src/data/kommunen-wegweiser.json` from the portal's REST interface.
The operator's system prompt guides how sparingly the model uses these data
for recommendations.

The advice catalogue opens with “Ausblick 2040”. `ausblickGrundlage` supplies
the same dated evidence to the model and the reader. It separates observations
from the Wegweiser projection relative to 2020 and identifies any association
or district projection as regional. Missing local projections are explicit.
The catalogue request also generates the implications for staff, services and
digitalisation. This adds no request and leaves the chat introduction unchanged.
The outlook travels with the catalogue through storage, refresh and export.
Older catalogues gain it on their next successful refresh.

`scripts/kommunen-aktualisieren.py` generates both `src/data/kommunen.json` (picker list, loaded by the browser after the page is usable, see
[kommunen-verzeichnis.ts](../src/components/check/kommunen-verzeichnis.ts))
and `src/data/kommunen-grunddaten.json` (server only) from one file, so their
display texts stay identical. Same-named municipalities in one district get a
`zusatz`, such as their association, in the display text.

Chat and catalogue also add a municipal politics section from
`kommunalpolitik.ts`. When the user picks a municipality and AI is enabled,
`GET /api/kommunaldaten` starts loading in the background, so the data are
usually ready when advice starts. Two sources are read: the current head of
administration from Wikidata (by AGS, property P439), and papers from the last
twelve months in the municipality's council information system via OParl,
filtered by administrative modernisation topics. `scripts/oparl-aktualisieren.py`
maps municipalities to OParl systems from the OParl endpoint directory; about 75
municipalities have a reachable system. Results are shared by all users, signed
in or not: in the `kommunal_cache` table when member accounts are configured,
otherwise in process memory. Entries stay valid for 24 hours, or one hour after
a source failed; concurrent requests share one fetch. Background loading pauses while ten lookups
run, so nobody can use the app to flood the sources. Advice waits at most five
seconds for data still loading and otherwise says they are unavailable. The
prompt marks names and titles as external data, not instructions; Wikidata is
labelled as community-maintained, and a paper is not a decision. For large
cities the six fetched pages cover only recent days; web search fills the gap.

The model can return a structured follow-up or request a catalogue refresh with
`[KATALOG_AKTUALISIEREN]`. The module removes the marker from displayed text.
Models often forget the marker, so the catalogue also refreshes after two
complete advice replies without one; follow-up questions do not count.
See [AI content](ai/README.md) for the exact protocol and prompt composition.

A reply is incomplete when the provider stopped at its output limit or the chat
stream broke off before its [end status](api.md#chat-stream). `beratung.ts`
keeps the received text, marks the message `unvollstaendig`, and shows it as the
stream showed it, without interpreting a follow-up question in it. The chat
shows a notice and offers to continue the last reply. Continuing sends the
conversation with the reply cut at its last complete word, plus a fixed request
to continue that never becomes part of the conversation, and appends the new
text to the same message; a reply without a complete word is requested again.
A failed continuation, or one that breaks off without new text, adds the usual
error notice and leaves the reply as it was and continuable. An incomplete reply
refreshes no catalogue: a refresh it requests, or one postponed for it, runs
once the reply is complete, also after a reload. Catalogue requests leave an
incomplete reply out of the conversation. Saved and tab state keep the mark, so
the reply can be continued after a reload; returning to the conversation does
not continue it automatically. A reply never grows past the per-message limit of
later requests and saved assessments: longer text ends at its last whole word
within the limit and stays incomplete, and a reply with less than 1,000
characters of room left is not offered for continuation.

The catalogue module accepts a nonempty list with nonblank titles and
descriptions, canonical German category labels, and valid classifications. A
longer name that starts with a label's first word, such as "Strategie und
Wirkungsziele", becomes that label; other names are rejected:

| Field | Values | Meaning |
| --- | --- | --- |
| `aufwand` | `niedrig`, `hoch` | Low or high effort |
| `verantwortung` | `eigen`, `fremd` | Within the user's authority or requiring someone else |

Measures with `verantwortung: "fremd"` must also name a decision-maker in `wer`
and the user's contribution in `eigener_beitrag`. These classifications form
the four groups shared by display and export. The sidebar exports the catalogue
as a PDF. The catalogue module also provides a Markdown export. Each measure
can include dated [sources](content.md#katalog-quellenjson). The model selects
URLs, and the server fills in the metadata from the operator list or that
request's Anthropic search results. A refresh matches sources anew for
unpinned measures. Measures without sources omit the source section.

Measures can also carry [check notes](content.md#pruefhinweisejson) in
`hinweise`: whom to ask before starting. The model picks IDs from the operator's
list, and the server adds the fixed text and the line for the municipality's
state. The catalogue stores the texts. State lines past their date are hidden
when displayed, so saved catalogues never show an expired one. Every catalogue
created with a list says that the notes are no legal advice and that a missing
note does not mean there is nothing to clarify. The app does not store or show
legal limits: they change often, differ by state, and local rules can be stricter.

Anyone can pin a measure in the current assessment. The browser saves
`fixiert: true` on that card with the catalogue in the tab and, for members,
in the saved assessment. Progress tracking and notes are separate. After
validating a refresh, the browser keeps the complete cards pinned at that
moment, including their sources. They replace suggestions with the same title
(including continuations via `bisher_nr`) and survive omission. The model
cannot pin or unpin. Editing answers or context keeps only the pinned cards
with `nurFixierte: true` until suggestions are regenerated, including after reload.

The catalogue instructions
([katalog-anweisungen.ts](../src/lib/katalog-anweisungen.ts)) ask for 6 to 9
measures, accept fewer when the context is thin, and prefer covering all four
groups. Validation does not enforce that count or distribution. Invalid
generated content fails the request. A failed refresh leaves the last accepted
catalogue available and displays an error. Existing saved or tab data is read
with a compatibility helper that discards a malformed legacy catalogue while
still validating its answers and conversation. New writes always use strict
validation. Restoring a conversation without a catalogue requests a new one
when AI is enabled and there is enough evidence, without sending another introduction.

### From a catalogue to action

The timeline groups first milestones locally by effort and decision authority.
A low-effort measure within the participant's authority comes first. One extra
constraint moves it to month three, both to month twelve. Within a group the
catalogue order holds. The participant can request a plan and a generic draft
independently. [umsetzung.ts](../src/lib/umsetzung.ts) validates them and matches
each to the original suggestion and context. If either changes, earlier work
remains available separately. The assessment stores the structured content.
[vorlage-export.ts](../src/lib/vorlage-export.ts) builds editable Word and Excel
tables locally using escaped text cells. The PDF includes the timeline and
already generated plans for matching measures.

## Member accounts

Accounts are optional. `getKontoCapabilities()` enables them when
`DATABASE_URL`, a `BETTER_AUTH_SECRET` of at least 32 characters, and an email
transport are configured, plus a valid HTTPS `BETTER_AUTH_URL` and explicit
`MAIL_FROM` in production. Without them,
account routes answer 404 or 503 and pages show no sign-in links.

- **Sign-in:** `/anmelden` requests a six-digit code (`/api/auth/email-otp/send-verification-otp`)
  and signs in with it (`/api/auth/sign-in/email-otp`). Unknown addresses get an
  account on first sign-in. Codes last 10 minutes, allow 5 attempts, and are
  stored hashed. Each address receives at most 5 codes per 10 minutes and 20 per
  day, which bounds guessing at 100 attempts per address and day; further
  requests are refused before a new code replaces the last one sent. Only
  sign-in requests count, because other code types send no mail.
- **Known browsers:** anyone can request codes for any address, so the limits above
  alone would let a stranger lock the owner out. Each sign-in and session renewal
  therefore sets the cookie `better-auth.geraet`
  ([anmelde-geraet.ts](../src/lib/anmelde-geraet.ts)), which proves that this browser
  signed in to the account before. All such browsers share a second allowance of the
  same size and have their own pending code (key `geraet-<account ID>`), so a stranger
  cannot use up their codes, replace the pending one or spend its five attempts.
  The cookie grants no access: signing in still needs the code. It is bound to the
  account ID and the signing secret, so it ends with the account. An account marked
  for deletion keeps its allowance, because its owner must sign in to restore it.
  Without the cookie, guessing stays bounded at 100 attempts per address and day;
  with it there are 100 more. A browser without the cookie (first sign-in, cleared cookies, private window)
  can still be locked out while someone keeps using up the shared allowance.
  The request limits per client IP address apply to known browsers too, so someone on
  the same connection can still block them, and anyone can without
  `TRUSTED_PROXY_IP_HEADER`.
- **Consent:** with `KONTO_EINWILLIGUNG=1`, `/anmelden` shows a checkbox for the
  privacy policy and terms in the content folder, and every sign-in must send the
  current text version (`einwilligungsFassung()` in `inhalte.ts`). Better Auth's
  request hook refuses a missing or outdated version before the code is checked,
  so the code stays valid; the session hook checks again and stores the first
  consent per member and version in `einwilligung`. Without any text, sign-in is
  refused. Signing in, not only signing up, needs consent, so the form does not
  reveal whether an address has an account.
- **Sessions** last 30 days. The browser's `/api/auth/get-session` call on member
  pages renews the session and cookie once a day; server-side lookups use
  `disableRefresh` because they cannot update the cookie. A session hook drops
  the IP address and user agent before a session is stored unless
  `KONTO_SITZUNG_IP_UA=1`; rate limits still read the client IP from the request.
- **Saving:** in `/check`, signed-out visitors see "Anmelden und speichern", which signs in
  and returns to `/check?speichern=1`; the tab's assessment is then saved. Signed-in
  members' assessments are created when they start the questionnaire or
  direct advice and saved automatically, debounced and in order. Each save names the revision it builds
  on; if another tab saved in between, the server answers 409 and the tab stops
  saving and offers the saved version. A tab restored after a reload compares its
  revision with the server first. If that check fails for a reason other than a
  missing session or assessment, the tab keeps the link and checks again later
  instead of offering to save a second copy. A refused creation because the
  account holds the maximum number of assessments (200) or its storage budget
  (20 MiB as stored) says so. A save refused for lack of space is not retried on
  a timer; it is sent again with the next change or when the tab becomes visible. Saves are limited to 240 per account per 15
  minutes. Lists and the admin account page read only the overview fields, which
  Postgres keeps in generated columns beside `stand` (`uebersichtSpalten`), so
  they never load or decompress whole conversations. Local and saved states are compared in the
  form the server stores them (`gespeicherteForm`). If `/check?bewertung=<id>`
  cannot be opened, the tab starts fresh with a notice instead of resuming a
  different assessment from `sessionStorage`. Saved state holds context, answers, phase,
  conversation (without client error notices), catalogue, and the questionnaire
  version the assessment was created with, validated by `leseBewertungStand`.
  Scores are recomputed when read. If a tab's conversation no longer validates,
  a reload keeps its context and answers.
- **Profile:** municipality, department, and role. They pre-fill new assessments
  and update when a member starts either path or saves a tab.
  Saved assessments keep the context they were created with.
- **Measure progress** belongs to a single saved assessment. Members expand a
  suggestion in the catalogue to select it. The browser first saves the current
  catalogue, even if the opening chat reply is still streaming. The server
  checks the selection against that member's saved catalogue. It keeps the
  original title, category and description for the municipality, department and
  level. Only an exact match shows the status on a refreshed card. A dropped or
  reworded suggestion remains editable in the earlier selections and in
  “Mein Bereich”. Neither the order nor a model's continuation number can move
  a note to another suggestion.
  The separate `bewertung.fortschritt` column survives assessment writes.
  Each edit or removal needs the current entry token. Account locking serializes
  progress and assessment writes against the same storage budget. The member
  overview reads status values only and loads the details on expansion.
  Starting another assessment creates a separate selection. Members can compare
  the new assessment with an earlier one as usual.
- **Repeating a check** creates a new assessment with the previous context
  and AI choice. The server verifies ownership and records the previous ID.
  Deleting the earlier assessment clears this link. Results and the account
  list link to the comparison. Members can still choose any two assessments.
- **Comparison** computes changes only for the same municipality, department,
  level, current questionnaire and matching answered questions per topic.
  A two-layer radar requires the same questions overall. The summary and next
  focus use the scores locally. Started and completed measures from the first
  assessment appear alongside the relevant topics without attributing causes.
- **Email reminders** are off by default. Each saved assessment has one optional
  date, three or six calendar months from opt-in, clamped to the last day of the
  target month in UTC. The member can replace or cancel it. A repeat or account
  deletion request clears it. [erinnerungen.ts](../src/lib/erinnerungen.ts) runs
  after migration and every six hours alongside account cleanup. Workers claim
  each due row transactionally and retry failed deliveries on the next pass.
  A crash after provider acceptance but before commit can result in a duplicate.
- **Deletion:** a member confirms with a fresh emailed code. The account is
  marked, all sessions end, and the account with all assessments is removed 30
  days later. Signing in during that window offers restoration. Admins can mark,
  restore, or immediately remove marked accounts and delete assessments. Removal
  rechecks the mark under a row lock, so a restore that wins the race keeps the account.
- **Admins** are the addresses in `ADMIN_EMAILS`; there are no stored roles.
  Admin rights also need a sign-in from the last 24 hours (`ADMIN_SITZUNG_STUNDEN`,
  measured from the session's creation, which renewal does not move). Admin pages
  send older sessions to `/anmelden?erneut=1`, which asks for a new code even
  though the member is signed in; admin routes answer 403 `NEU_ANMELDEN`.

`src/instrumentation.ts` first starts the optional [error reports](deployment.md#error-reports)
when `SENTRY_DSN` is set. It applies SQL migrations from `drizzle/` at server start,
waiting at most 15 seconds, and retries failed migrations in the background.
After the first successful migration it removes expired accounts, then every
six hours. The assessment never waits on the database.

### Organisation access

An account can remain independent or belong to several organisations. Each
creator must choose a visibility mode and administers only that organisation.
Invitations require a matching signed-in address and are consumed
in the membership transaction. Reissuing an invitation invalidates the old link.
Joining and sharing name the mode the member saw; the server refuses them when
the mode has changed since.

Admins prepare a rollout with units and details about the municipality. Units
are a flat list; the tree with templates from issue #19 does not exist yet.
Each unit can have a reusable link for a circular mail (`einheit.link`), valid
for 90 days, replaceable and revocable. Anyone with the link can join, so its
page shows the mode before sign-in. A member has one unit per organisation and can
only change it without an active share. Deleting a unit keeps its members and, in
named mode, moves them and their shares to the pool without a unit.

`/check?neu=1&organisation=<id>` starts an assessment with the prepared
municipality and `kontext.vorgaben`: size, structure and initiatives as one text.
The assessment keeps its own copy, which members see before they start and can
drop. Someone else wrote it, so chat and catalogue requests send it as JSON in a user
message and never among the instructions. A share never contains it.

On explicit sharing the server reads the chosen revision of an owned assessment
and copies the level, version and answers. Named shares also copy the catalogue;
one account's shared catalogues may take at most 20 MiB in the database.
The organisation admin sees the member email and sharing time in named mode.
Private assessment queries remain owner-scoped. Members can withdraw shares
or leave while keeping the original assessment. Deleting the assessment also
removes its shares.

An admin can change the mode from anonymous to named, not back. The change
deletes all anonymous contributions in the same transaction, so there is nothing
left to reveal. The assessments stay bound as anonymous, so members need a new
one to share by name. Going back would mix averages
with answers the admin has already seen by name.

#### Participation and reminders

`beteiligung.ts` turns the counts per unit into what the admin sees: invited
people (entered by hand, since a link has no recipient list), started, completed
and the rate. Completed means shared. Started is a flag without a time on the
membership, set when a member starts a check for the organisation.

In anonymous mode the admin only learns full steps of three (`erreichteStufen`):

- Units below the first step get no row, only a shared line without numbers.
- Members without a unit form one more group with the same steps and count in the
  total from the first step on. Below it nothing says that they exist, not even
  that line. In named mode their row appears once one of them starts.
- The total adds up the shown steps. The exact sum would reveal small units.
- A step that was shown is stored and stays. If it disappeared when a member the
  admin knows about moves or leaves, it would tell that they took part.
- A start does not move to another unit with the member. A removed unit stays in
  the database, marked as `entfernt`, so its members never merge with others.
  Its published averages stay visible, its participation does not.
- The admin does not count, and nothing says who took part.

The change to named mode resets the started flags and deletes removed units, so the
exact counts there only cover what members did after seeing the named notice.

Admins can remind everyone who has not shared, at most once in three days for
the whole organisation: members and open personal invitations, but not the admin
or accounts marked for deletion. Each recipient and the mode are checked again
right before sending. Sending continues after the response, and neither the
response nor its duration says how many people are missing. A restart during
sending loses the rest.

Steps still show when a third, sixth or ninth member finishes. Whoever adds
accounts of their own to a unit can use that to learn that one more person took part,
but not what they answered. The mail system of the organisation may also see who
receives a reminder.

#### Anonymous averages

Anonymous sharing allows one active assessment per member. `werteAnonymAus` is
the only path from these contributions to numbers, and `anonymeWerte` in
`organisationen.ts` is the only query that feeds it. It never sends other
members' rows to the browser.

Means are built from fixed groups, separately per unit and topic, and stored in
`anonyme_gruppe` before they are shown:

- A group consists of exactly three contributions that were in no group of the
  topic before. A single new contribution therefore never changes a mean.
- When a member withdraws or leaves, their group stops counting for good. The
  other two are not used again: with them in a second group, both means together
  would narrow down the answers of the member who left.
- "Gesamt" follows from the shown, rounded topic means and needs all five. A
  mean of the members' own totals would hint at topics that are withheld.
- The organisation's means are computed from the shown, rounded means of its units,
  weighted by the one count each unit shows (`fasseEinheitenZusammen`). They say
  nothing beyond the units, in any combination. Counts per topic stay hidden and do
  not affect the total, and units never appear in the order of their contributions. A unit below three contributions appears nowhere, not
  even in the total, since subtracting the visible units would reveal it.
- When a unit is removed, its published groups stay as they are. Its waiting
  contributions never join those of another unit.

Published groups never overlap, so sums and differences of published means only
ever lead to other whole groups.

Answers known from elsewhere would undermine this. An admin therefore cannot
contribute to their own anonymous organisation. The first share binds an
assessment (`bewertung.bindung`) either to named sharing or to this one
anonymous organisation until it is deleted. An assessment that was counted once
cannot be shared again after a withdrawal; members start a new one.

Averages from before these groups existed were not recorded. Migration `0007`
marks their contributions with the group `alt`, which never counts, and asks
those members for a new contribution. Withdrawn earlier shares left no trace.

This does not protect against everything. Two of three members who tell the admin their answers
reveal the third. An admin can invite accounts of their own. If a mean is 0 or
100 percent, every member of the group answered that way.
Operators with database or `ADMIN_EMAILS` access can see individual assessments.

#### Combined report

`/konto/organisation/{id}/bericht` turns a selection into averages per category for
the organisation and each unit, an optional AI draft and a PDF. The browser sends only
IDs. `bericht()` in `organisationen.ts` rereads them for this admin and mode, and
`bericht.ts` computes every number again from the answers. The AI route rebuilds the
report the same way and returns it with the text, so both describe the same
assessments. The server stores neither.

| | Named mode | Anonymous mode |
| --- | --- | --- |
| Selection | Shared assessments, filtered by unit, sharing date or person, at most 200 | Units that already show averages |
| Values | Means of the listed scores | The stored groups of three, as on the organisation page |
| List | Email, unit, date, level, version and total per assessment | Questionnaire version and count in steps of three |

Units may share a name. `eindeutigeNamen` numbers repeated names, so their values never
mix.

A filter by period or person would cut through the groups of three, so the anonymous
request schema has no field for either. An unknown unit and one that is still too small
get the same answer.

The AI receives the organisation's and units' names, the averages, the counts and the
details the admin prepared, all as data. It never gets email addresses, single
assessments, dates or members' catalogues, and no official municipal data. Addresses the
admin typed into a name or the details are removed first. Its reply
holds common points, differences and one catalogue. Sentences and measures that name
scores are dropped, since the computed numbers are the only ones.

## State lifetime and external services

| Data | Owner | Lifetime |
| --- | --- | --- |
| Assessment context, answers, results, conversation, catalogue | Browser `sessionStorage` (`kompass_sitzung`), written through `sitzungsspeicher.ts` | Until the tab closes or the member signs out; a reload restores it |
| Saved assessments, profile, accounts, sessions | PostgreSQL, when accounts are enabled | Until deleted; accounts 30 days after a deletion request |
| Attached document names and extracted text | Advice controller in page memory | Cleared on removal, reload, leaving the check or provider change |
| Category explanations | Browser page memory | Requested again after a reload |
| Advice instructions, reference examples, product name, footer, privacy policy, terms, home page sections | Operator content in `inhalte/` or `KOMPASS_INHALTE_DIR` | Until a file update or deployment |

[Data storage and privacy](privacy.md) lists all stored and transmitted data
with retention, including server memory, logs and external services.

AI settings are read on the server at request time; the code holds no model IDs.
Availability checks detect a configured key and model, not valid credentials, an
existing model or a healthy provider. `ki-anfrage.ts` passes the advice prompt to
`ki-anbieter.ts` as a separate first block so it stays a cacheable prefix. The health
endpoint checks only whether the application responds.

Logos and fonts are served by the application. Operators replace the logos in
`public/marke/`. Fonts are committed under
`src/app/fonts/` and loaded with `next/font/local`. See
[deployment](deployment.md) for provider data flow.
