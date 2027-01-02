# HTTP API

These routes support the application's own browser client. They are not a
versioned public API. Advice routes need no authentication; account routes use
the Better Auth session cookie. Requests and responses use JSON unless noted.
German field names and enum values are part of the current contract.

## Routes

| Method and path | Purpose | Success response |
| --- | --- | --- |
| `GET /-/healthz` | Process liveness | `{ "status": "OK", "timestamp": "<ISO timestamp>" }` |
| `POST /api/nutzung` | Increment a [daily usage count](privacy.md#daily-usage-counts) | 204 with no body |
| `POST /api/erklaerung` | Explain one assessment category | `{ "erklaerung": "<text>" }` |
| `POST /api/chat` | Generate the next advice reply | Streamed `text/plain` reply with an [end status](#chat-stream) |
| `POST /api/katalog` | Create or update an action catalogue | A validated `Katalog` object |
| `POST /api/umsetzung` | Generate a plan or editable draft on demand | A validated plan or draft |
| `GET /api/kommunaldaten?name=<display text>` | Official base data the advice uses for a picked municipality; no AI call. With AI enabled it also starts loading municipal politics data in the background | `{ gefunden: true, ags, kurzfassung, quelle }` or `{ gefunden: false }` |

Add `diagramm=schulden` to the municipal data request to receive
`{ stand, werte: [{ label, wert }, ...] }` for municipal and state average debt
per capita in euros, or `null` if either is missing. This reads bundled data only.

All four advice routes accept `X-KI-Anbieter` with the selected provider ID
(`mistral`, `anthropic` or `openai`). The browser sends it on every request.
Omission works only with the legacy single-provider configuration. A missing
required ID or an unavailable selection returns 503 before any provider call.
The server resolves credentials, model and effort independently for each request.

Advice routes allow 120 requests per 15 minutes (`KI_IP_MAX_REQUESTS`) for a
shared anonymous identity, or per IP only when a trusted proxy header is
configured. Signed-in members get 240 requests per account. A process-wide budget
defaults to 1,200 per 15 minutes; at most 8 provider calls run at once, and further
requests wait up to 90 seconds for a slot. Rejections answer 429 with
`RATE_LIMITED` and `Retry-After`. Counters are process-local. See
[proxy configuration](deployment.md#proxy-trust-and-ai-limits).

Requests need `Content-Type: application/json`, otherwise they answer 415. Other
websites cannot send that type without permission, so they cannot start AI calls
from their visitors' browsers.

AI JSON bodies are streamed with a 128 KiB byte limit before parsing. Context
strings are capped at 300 characters, histories at 40 user/assistant messages
and 40,000 characters total, with 20,000 characters per message. Chat requires a
nonempty history ending with a user message. The browser selects recent provider
context without discarding the full saved conversation, and does not duplicate
catalogue history under a second JSON key.

## Usage counts

`POST /api/nutzung` accepts a single JSON string up to 64 bytes, such as
`"start"`, `"frage:1"` or `"ergebnis:unter5"`. The server accepts only the
[listed events](../src/lib/nutzung.ts) and canonical question numbers. It
determines the date and sign-in state itself. Unknown values, sign-in events
without a session, disabled accounts and database failures return 204 without
counting. Invalid JSON returns 400 and oversized requests return 413. With
accounts enabled, the configured public origin must match (403). A separate
process-wide limit of 1,200 requests per minute returns 429 with `Retry-After`.

## Account routes

These exist only when member accounts are configured; otherwise they answer 503
with `KONTEN_INAKTIV` (`/api/auth/*` answers 404). They answer 401 without a
session and 403 with `KONTO_VORGEMERKT` while the account is marked for
deletion, except where noted. `POST`, `PUT`, and `DELETE` requests need an
`Origin` header matching the configured full public origin, including scheme and port.

| Method and path | Purpose | Success response |
| --- | --- | --- |
| `/api/auth/*` | Better Auth: `email-otp/send-verification-otp` (429 after 5 sign-in codes per address in 10 minutes, or 20 per day with `code: "CODES_PRO_TAG"`, counted separately for browsers with the `better-auth.geraet` cookie; other code types send no mail and do not count), `sign-in/email-otp`, `get-session`, `sign-out`. With `KONTO_EINWILLIGUNG=1`, `sign-in/email-otp` also needs `einwilligung` with the current text version: 400 `EINWILLIGUNG_FEHLT` without it, 409 `EINWILLIGUNG_VERALTET` for an older one, both before the code is checked; without legal texts both endpoints answer 503 `EINWILLIGUNG_OHNE_TEXTE` | Better Auth responses; sets the session cookie and, on sign-in and renewal, `better-auth.geraet` |
| `GET /api/konto` | Email, admin flag (true only within 24 hours of signing in), profile, deletion status (also while marked) | `{ email, admin, profil, loeschungBeantragtAm, endgueltigAm }` |
| `PUT /api/konto` | Save `{ profil: { kommune, funktion, fachbereich } }` | `{ profil }` |
| `POST /api/konto/loeschcode` | Email a code that confirms deletion (5 per 10 minutes) | `{ gesendet: true }` |
| `POST /api/konto/loeschen` | Confirm deletion with `{ code }`; ends all sessions | `{ geloescht: true, endgueltigAm }` |
| `POST /api/konto/wiederherstellen` | Undo a deletion request (also while marked) | `{ wiederhergestellt }`, `false` if the account was not marked |
| `POST /api/organisationen` | Perform one organisation action as the signed-in member | `{ id }` with the organisation ID |
| `POST /api/organisationen/bericht` | Compute a [combined report](architecture.md#combined-report) as the organisation's admin | Report with averages per unit; nothing is stored |
| `POST /api/bericht` | Draft the report's summary and catalogue with AI; same body, provider in `X-KI-Anbieter` | `{ bericht, text }` |
| `GET /api/bewertungen` | Own saved assessments with revision, recomputed overview, selected status values, previous ID and reminder date | `{ bewertungen: [...] }` |
| `POST /api/bewertungen` | Save `{ stand }` as a new assessment (max. 200 per account, 409 `ZU_VIELE`) | `201 { id, revision: 1 }` |
| `GET /api/bewertungen/{id}` | One own assessment | `{ id, vorherigeId, revision, erstelltAm, aktualisiertAm, stand }` |
| `PUT /api/bewertungen/{id}` | Replace its state with `{ stand, revision }`; 409 `KONFLIKT` if `revision` is no longer current | `{ gespeichert: true, revision }` |
| `GET /api/bewertungen/{id}/fortschritt` | Read the member's selection and private notes | `{ fortschritt: [...] }` |
| `PUT /api/bewertungen/{id}/fortschritt` | Select, edit or remove one measure | `{ fortschritt: [...] }` |
| `POST /api/bewertungen/{id}/wiederholung` | Start a fresh assessment linked to this result, cancelling any reminder | 201 with `{ id, revision }` |
| `PUT /api/bewertungen/{id}/wiederholung` | Schedule or replace one reminder with `{ monate: 3 }` or `{ monate: 6 }`, cancel with `{ monate: null }` | `{ erinnerungAm }` (ISO timestamp or null) |
| `DELETE /api/bewertungen/{id}` | Delete it | `{ geloescht: true }` |
| `POST /api/admin/konten/{id}` | Form field `aktion`: `abmelden`, `loeschen`, `wiederherstellen`, `endgueltig-loeschen` | `303` to the admin page |
| `POST /api/admin/bewertungen/{id}` | Form field `aktion=loeschen` | `303` to the account page |

`stand` is validated by `leseBewertungStand` in
[bewertung.ts](../src/lib/bewertung.ts): `version: 1`, `fragebogenVersion`,
`phase`, `aktuelleFrage`, optional `uebersprungen` (skipped question IDs),
`kontext { orgName, funktion, positionFachbereich, ebene }`,
`antworten`, `nachrichten` (at most 500), `katalog` (or `null`), optional `material` and `kiAnbieter`
(provider ID or `null` for “Ohne KI”, optional for older assessments).
Bodies over 4 MB answer 413. Each account's stored states may take 20 MiB of database space;
a `POST` or `PUT` that would exceed it answers 413 `SPEICHER_VOLL`. `POST` and `PUT`
together allow 240 saves per account per 15 minutes, then 429 `RATE_LIMITED` with
`Retry-After`. Lists read only the fields an overview needs, never whole states.
Other users' assessments answer 404. Admin routes answer 403 unless the session's
address is listed in `ADMIN_EMAILS`, and 403 `NEU_ANMELDEN` when that admin signed
in more than 24 hours ago.

Progress writes share the account save rate and storage limits. The body limit is
16 KiB. To select a saved suggestion send `{ massnahme, status, notiz }`, with the
exact `titel` (up to 200 characters), `beschreibung` (2,000), `bereich` (100),
`kommune` (300), `fachbereich` (300) and `ebene` (50) in `massnahme`. Each
assessment can track up to 24 measures. Status is `geplant`, `in_umsetzung`,
`erledigt` or `verworfen`. The note can be empty or up to 400 characters.
Edits send `{ fassung, status, notiz }`, removal sends `{ fassung, entfernen: true }`.
Each write replaces the entry's `fassung` UUID. Stale tokens, duplicate or
missing suggestions and the selection limit return 409.

Organisation actions use the [strict request schema](../src/lib/organisation.ts)
and the account save rate limit. Creation takes `name` and an explicit `modus`
(`anonym` or `namentlich`). Only the creator can invite by email (30 per hour)
or dissolve the organisation, or change it from `anonym` to named with
`namentlichWerden`. The creator also manages details (`vorbereiten`), units (`einheitAnlegen`,
`einheitAendern`, `einheitLoeschen`) and their links (`linkErneuern`,
`linkSperren`), and can send a reminder (`erinnern`) once in three days. The
response never says to how many people. `beginnen` marks a member's start. Joining consumes a personal `einladung` once for the invited
address within seven days, or uses a unit's link within 90 days, and names the `modus` the member saw. Sharing checks the member's `bewertung` ID, current
`revision`, organisation `id` and `modus`. Withdrawal uses both IDs. Leaving
removes all of that member's shares in the organisation. The server renders
views at `/konto/organisation/{id}` and named details with `?bewertung={id}`.

Both report routes take `{ id, modus: "namentlich", bewertungen: [ids] }` or
`{ id, modus: "anonym", einheiten: [ids or null] }`. Any other field is refused. They
answer 404 `KEINE_DATEN` for foreign organisations, another mode and selections
without data alike.

## Advice requests

`/api/umsetzung` accepts either `{ art: "vorlage", thema, bereich }` for a generic
table or `{ art: "plan", massnahme, funktion, positionFachbereich, ebene, verlauf }`
with optional integer `teamgroesse`. It returns structured JSON matching
[umsetzung.ts](../src/lib/umsetzung.ts). The browser saves these entries in
the assessment's optional `material` array. File downloads require no request.

Other advice requests use municipal context fields `orgName`, `orgTyp`, `funktion`,
and `positionFachbereich`, plus the assessed level `ebene` (`gesamtverwaltung`,
`amt`, or `team`; default `gesamtverwaltung`). `/api/erklaerung` takes `ebene` at
the top level; chat and catalogue requests send it as `assessment.ebene`. The
level selects the question wording used for evidence. The UI sets `orgTyp` to `Kommune`; department and role
can be empty. Answers map canonical question IDs to integer values from zero
through four. Omit skipped questions.

Chat and catalogue accept optional `dokumente`, an array of up to three
nonempty strings totalling at most 24,000 UTF-16 code units within the request
byte limit. The browser accepts files of at most 5 MiB each and PDFs up to
100 pages. It sends extracted text separately from the conversation.

Chat and catalogue requests accept an empty or omitted `assessment.antworten`.
The server then sends context and conversation without assessment scores.
The municipality (`orgName`) is still required. Saved overviews return
`null` for `prozent`, `stufe` and `stufeLabel` until the first answer or when the questionnaire version differs from the current one.

For `/api/erklaerung`, send `antworten` directly and a `kategorie` ID:

```json
{
  "orgName": "Example municipality",
  "funktion": "Department head",
  "positionFachbereich": "Staff development",
  "kategorie": "personal",
  "antworten": { "f7": 2, "f8": 1 }
}
```

Category IDs are `strategie`, `fuehrung`, `personal`, `digitalisierung`, and
`kooperation`. If the selected category has no answered questions, the route
returns a fixed German explanation without calling the AI provider, provided
advice is enabled.

For `/api/chat`, wrap answers in `assessment.antworten` and supply `messages`:

```json
{
  "orgName": "Example municipality",
  "orgTyp": "Kommune",
  "funktion": "Department head",
  "positionFachbereich": "Staff development",
  "assessment": { "antworten": { "f7": 2, "f8": 1 } },
  "messages": [{ "role": "user", "content": "Where should we start?" }]
}
```

Chat and catalogue requests may include a saved assessment UUID in
`bewertungId`. For a same-origin request with an active owner session and
matching context, the server adds the selected titles and current status values
to the provider request. Advice still works without a saved assessment.

Message roles are `user` and `assistant`. Responses remain German under the
system prompt. The reply may contain the
[follow-up or catalogue protocol](ai/README.md#response-protocol).

### Chat stream

The chat reply streams as UTF-8 text. When the provider ends the reply, the
stream adds a NUL character (`\0`) and the end status: `vollstaendig`, or
`abgeschnitten` when the provider stopped at the output limit (Anthropic
`max_tokens`, OpenAI `max_output_tokens`, Mistral `length`), at the context
window, or with a web search still paused. The server removes NUL characters from
the reply text. A stream without this end broke off, for example after a
provider error or a lost connection. `CHAT_ENDE` in
[beratung-http.ts](../src/lib/beratung-http.ts) defines the character; the
transport returns the text and whether the reply is complete.

The browser keeps an incomplete reply and offers to continue it. Continuing
sends the conversation with the reply cut at its last complete word, followed by
a fixed German user message that asks the model to continue. The browser
appends the new text to the same reply.

`/api/katalog` takes the same context and assessment, with `chatHistory` instead
of `messages`. Set `nurAktualisieren` to `false` for the initial catalogue. For
an update, set it to `true` and send the previously accepted catalogue as
`bisherigerKatalog`. The previous catalogue can include `fixiert: true` on
individual measures. The browser preserves those measures when it accepts the
response. The browser adapter constructs these requests in
[beratung-http.ts](../src/lib/beratung-http.ts).

The catalogue response has `version`, `org_name`, `erstellt_am`, `disclaimer`,
and a nonempty `massnahmen` array. Each measure has `titel`, `beschreibung`,
`bereich`, `aufwand`, and `verantwortung`. External responsibility also requires
`wer` and `eigener_beitrag`. `bereich` uses the exact German label from
`KATEGORIEN`, not its category ID. Each new measure includes `quellen`, an
array of up to three [source objects](content.md#katalog-quellenjson). For a
web result, `art` is `Web` and `datum` is the search date in UTC. An empty
array means no matching source. Older measures can omit this field. With a
list of [check notes](content.md#pruefhinweisejson), each new measure includes
`hinweise`: objects with `id`, `titel`, `text`, `grundlage`, `geprueft` and,
for a known state, `land`. A refresh sends only their IDs to the provider. See the
[catalogue model](../src/lib/massnahmenkatalog.ts) for types and validation.

New catalogues include `ausblick` with the server's dated `grundlage` and
`folgen` (`personal`, `leistungen`, `digitalisierung`), or `folgen: null` for
unmatched municipalities or unusable model text. Older catalogues without
`ausblick` remain valid. Refreshes always derive the evidence from `orgName`.

Routes recompute assessment evidence from answers. Submitted totals, percentages,
category scores, and question wording do not override canonical definitions.

## Failure behavior

| Status | Current use |
| --- | --- |
| 400 | Malformed JSON, invalid request shape, answers, category or previous catalogue |
| 413 | Request body exceeds the route byte limit, or a save exceeds the account's storage (`SPEICHER_VOLL`) |
| 429 | AI, save, or sign-in code limit reached; AI and save limits answer `RATE_LIMITED` with `Retry-After` |
| 503 | Unavailable AI settings or invalid provider choice, with `AI_UNAVAILABLE` in `code` |
| 500 | Advice provider failure or invalid generated catalogue content; the message is generic. A chat provider failure after the reply has started breaks off the stream instead |

Error responses normally contain `error`.

All advice handlers validate JSON shape and size before provider calls and derive
their own assessment evidence. Invalid generated catalogue entries fail the
refresh; the browser keeps its last accepted catalogue. Account bodies and auth
POSTs are limited to 16 KiB, saved-assessment writes to 4 MiB, and admin URL-encoded
forms to 16 KiB. Other form encodings are not accepted by the admin action routes.
Browser advice transport presents a generic unavailable message for unsuccessful
HTTP responses.
