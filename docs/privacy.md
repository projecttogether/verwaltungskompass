# Data storage and privacy

This guide lists which data the application stores or transmits, where, and for
how long. Operators can use it as input for their privacy policy and records of
processing. It describes the code in this repository only, not the operator's
reverse proxy, hosting, backups or provider contracts, and it is not legal
advice. The [operator tasks](#operator-tasks) at the end are outside the code.

## Settings that change what is processed

| Setting | Effect |
| --- | --- |
| AI provider key and matching model | AI features send assessment data to the selected provider ([AI provider](#ai-provider)). Without them nothing leaves the server for AI |
| Account settings (`DATABASE_URL`, `BETTER_AUTH_SECRET`, mail) | Enable sign-in, saving, [daily usage counts](#daily-usage-counts), the [database](#database) and [mail provider](#mail-provider). Without them there is no database and no cookie |
| `KONTO_EINWILLIGUNG=1` | Sign-in requires consent to the privacy policy and terms; consent is stored per text version ([consent](#consent-at-sign-in)) |
| `KONTO_SITZUNG_IP_UA=1` | Sessions also store the IP address and user agent. Off by default |
| `SENTRY_DSN` | The server sends [error reports](#error-reports) to Sentry. Without it nothing is reported |
| `TRUSTED_PROXY_IP_HEADER` | Rate limits count per client IP address held in [server memory](#server-memory). Without it, all anonymous clients share one counter and no IP address is kept |
| `inhalte/datenschutz.md`, `inhalte/nutzungsbedingungen.md` | Pages `/datenschutz` and `/nutzungsbedingungen` and their links; see [operator content](content.md#privacy-policy-and-terms) |

## Browser

| Data | Storage | Lifetime |
| --- | --- | --- |
| Municipality, department, role and level; AI choice; answers, skipped question IDs, current phase and question; conversation, with a flag on a reply that was cut off; action catalogue including pinned measures, requested plans with optional team size, draft tables and their original measure and context; questionnaire version; for members the saved assessment's ID, previous assessment ID and revision | `sessionStorage` key `kompass_sitzung` | Until the tab is closed (a browser may restore it when a closed tab is reopened). Signing out clears it in that tab |
| Attached file names and extracted text | Page memory only for this check | Cleared on removal, reload, leaving the check or switching providers, including switching AI off |
| Category explanations, a reply while it streams, open selection details and notes | Page memory | Until reload or leaving the page |
| Start time of a fresh check, only when accounts are enabled | Page memory | Until the first result, reload or leaving the check |
| Session token | HttpOnly cookie `better-auth.session_token` (`__Secure-` prefix over HTTPS), only after sign-in | 30 days, renewed at most daily while the member uses member pages; deleted at sign-out |
| Proof of an earlier sign-in, for at most five accounts: for each an expiry day and a keyed hash (HMAC) of the account ID and that day. It contains no address and no device identifier and signs nobody in; it only gives the browser its [own code allowance](architecture.md#member-accounts) | HttpOnly cookie `better-auth.geraet` (`__Secure-` prefix over HTTPS), sent only to `/api/auth`, only after sign-in | 365 days from the last sign-in or session renewal; stays after sign-out. Once the account is removed it matches nothing |

There are no other cookies, no `localStorage` entries and no external scripts.
Fonts and logos are served by the application. The content
security policy only allows images from the application itself.

## Requests from the browser

| Request | Data sent to the server | When |
| --- | --- | --- |
| `POST /api/nutzung` | One fixed event name, including a duration range for results | Only with accounts enabled, on a page view or action |
| `GET /api/kommunaldaten` | Municipality name as typed or picked | During municipality selection with AI enabled or when displaying a debt comparison in a reply |
| `POST /api/erklaerung`, `/api/chat`, `/api/katalog` | Selected provider ID in the header, context (including details an organisation prepared), answers, recent conversation (at most 40 messages), accepted catalogue, optional extracted document text for chat and catalogue only, saved assessment ID for member chat and catalogue requests | When users open results or start advice directly, only with AI enabled |
| `POST /api/umsetzung` | Selected provider ID and the plan or draft inputs below | Only when the participant requests material for a measure |
| `POST /api/organisationen` | Action, organisation name and mode, details about the municipality, unit name and size, invited email, invitation or organisation ID, assessment ID and revision as applicable | Only when a member acts on an organisation or a share |
| `POST /api/organisationen/bericht`, `/api/bericht` | Organisation ID, mode, IDs of the selected assessments or units; for the second also the selected provider ID in the header | Only when an organisation admin creates a combined report or asks for its AI draft. Nothing is stored; the PDF is created in the browser |
| `/api/auth/*`, `/api/konto*`, `/api/bewertungen*` | Email address, sign-in code, consent version, profile, assessments, selected measures, status and notes, choice of reminder interval | Only with accounts, when signing in, saving or scheduling a reminder |

The application does not store request bodies outside the database tables
below. The start page and the first step of `/check` tell users, before the
first AI request, that their progress stays in the tab and what AI features
send to which provider ([datenschutz-hinweis.tsx](../src/components/datenschutz-hinweis.tsx)).

## Daily usage counts

With account settings configured, the browser reports views of the home,
check, sign-in, member, comparison and legal pages to this application.
It also reports a fresh check, submitting the context, the first answer to
each question (number only), showing results from the questionnaire, starting
advice, creating a catalogue, exporting a PDF and completing sign-in.
It sends no entered data, selected answers, URLs with parameters or identifiers
in the event. The referrer is limited to the origin. No analytics service,
additional cookie or browser storage is used.

The browser groups elapsed time from a fresh start to the first result into
under 5, 5 to under 15, 15 to under 30 or at least 30 minutes. This includes
idle time. A resumed check or another evaluation has no duration.

As with other requests, the server receives ordinary HTTP headers and any
existing session cookie. It checks the session without renewing it to select
the signed-in or anonymous counter. Each accepted event increments one
PostgreSQL counter for that calendar day in Europe/Berlin. The application
keeps no event log, IP address, user agent, exact time, account ID, session
ID or free text for analytics. The request limit also uses no identifiers.
Operators should check their own proxy and access log settings.

Only admins can see the last 14 days at `/admin/nutzung`. Counts describe
actions and cannot link steps to a person or session. Skips, repeated actions,
checks spanning days and dropped requests affect completion ratios. Account
deletion leaves shared counts unchanged.

## AI provider

Only with AI enabled. The server sends each request to the selected provider
(Anthropic, OpenAI or Mistral AI). The operator supplies the app server and AI
storage locations shown in the selector. These labels do not limit where the
provider processes requests. Verify them against your contract and account.

The user can change providers or select “Ohne KI”. Switching to another provider
can share previous messages and measures after confirmation. Switching off
stops new AI requests and cancels pending work. It clears attachments, keeps the conversation and saved data and cannot recall data already sent. No automatic provider failover
occurs. A restored assessment without an available saved choice starts with
AI paused.

| Route | Content sent to the provider |
| --- | --- |
| Category explanations | Role, department, municipality, the category's answers with their wording, official base data of the municipality |
| Chat | The [advice prompt](ai/README.md) (operator texts), municipality, role, department and level, official base and structure data, public municipal politics data, assessment evidence if available, the recent conversation. To continue a cut-off reply, its text up to the last whole word and a fixed instruction to continue it |
| Catalogue | As chat, but the conversation without an incomplete reply or continuation request, plus the operator's source list and the topics of the check notes, previous measures including pin flags and check note IDs but without their sources and the dated municipal evidence for the 2040 outlook |
| Implementation plan | Measure without source links or pin state, role, department, level, optional team size, recent complete conversation and suggested timing |
| Draft | Measure title and topic only |
| Combined report | The [advice prompt](ai/README.md), the names of the organisation and its units, average scores and counts per unit, the details the admin prepared, the operator's source list and the topics of the check notes. No email addresses, single assessments, dates or members' catalogues; in anonymous mode only averages from groups of three |

Guests and members can attach PDF, DOCX and UTF-8 text files in the chat.
Before selection the app names the provider and asks users to exclude personal
data. The browser extracts text locally. The app forwards only numbered text
through its server to that provider on subsequent chat and catalogue requests,
including automatic refreshes. The app keeps no file or extracted text in
browser storage, saved assessments or logs. Requests with attachments omit web
search and explicit conversation caching. The provider's retention terms still
apply. Removing a document cannot recall prior requests. Replies and catalogues
can quote the text and may later be saved, exported, included in another
request or, for a named catalogue, shared with an organisation admin.

The browser generates Word and Excel files locally. Changes to a downloaded
file stay outside the application.

The outlook is part of the catalogue in the browser tab and in saved
assessments. On refresh the server rebuilds its evidence from the municipal
data and omits the previous outlook from the provider request.

Chat and catalogue requests also include the titles and current statuses of
measures the member selected in this assessment for the same municipality,
department and level. The provider receives no progress notes, edit times,
entry tokens or account and assessment IDs. Notes are also excluded from
tab storage, admin views and PDF exports.

Without attachments, Anthropic chat and catalogue generation can run Anthropic's web search.
The model derives queries from the request and may include the municipality.
The catalogue instructions limit searches to public topics and places.
The app stores selected source titles, types, dates and URLs with the catalogue
in the tab and in saved assessments. Search result blocks stay within the
provider request and its continuations. The server never opens these links.
Following a link contacts the destination from the user's device. Links in chat
replies show the target's host next to their text, because an attached document
can talk the model into a link that carries document text in its address. OpenAI requests
set `store: false`. Retention, training use and the location of processing
follow the provider's terms and the operator's contract; the application cannot
change them.

## Other services called by the server

| Service | Data sent | Stored |
| --- | --- | --- |
| Wikidata | Official municipality key (AGS) | Public result cached for 24 hours (1 hour after a failure): in the `kommunal_cache` table with accounts, otherwise in server memory |
| Council information systems (OParl) | The system's public paper list URL | As above |

These requests contain no data about the user. They start when a user picks a
municipality and AI is enabled.

## Mail provider

Only with accounts. MailerSend receives the recipient's email address and a
message with the six-digit sign-in or deletion code, the product name and the
application's URL. If a member opts in, MailerSend also receives the account
address and a one-time reminder with the product name and a link to the member
area. It contains no assessment data. For organisation invitations MailerSend
receives the invited address, visibility mode and one-time link. If an admin sends a
reminder, MailerSend receives the addresses of members without a share and of open
invitations, the visibility mode and a link. Retention follows MailerSend's terms. In development,
`KONTO_MAIL_KONSOLE=1` prints these emails to the server log instead.

## Server memory

All of it is lost on restart. Counters are removed within a minute after their
window ends ([limiter.ts](../src/lib/limiter.ts)); Better Auth prunes its own.

| Data | Purpose | Window |
| --- | --- | --- |
| Client IP address (IPv6 per /64) or account ID, with a request count | AI request limits | 15 minutes |
| Email address (lower case), or the account ID for browsers that signed in before, with a count | Sign-in codes per address | 10 minutes and 24 hours |
| Account ID, with a count | Organisation invitation limit | 1 hour |
| Account ID, with a count | Saves and deletion codes per account | 15 and 10 minutes |
| One shared count per server process | Usage reporting limit | 1 minute |
| Client IP address and request path, with a count | Better Auth request limits | 1 to 10 minutes |
| Requests waiting for or using a provider slot | AI concurrency | During the request (at most 90 s waiting, 120 s provider call) |
| Public municipal politics data | Cache without accounts | 24 hours |

Without `TRUSTED_PROXY_IP_HEADER`, the IP-based counters use one shared
identity instead of addresses.

## Database

Only with accounts, in PostgreSQL ([schema.ts](../src/lib/db/schema.ts)).
Account deletion removes user-linked rows. Pending invitations use the
recipient email address and expire after seven days. Sign-in codes also use
the email address and expire after ten minutes.

| Table | Contents | Lifetime |
| --- | --- | --- |
| `user` | Email address, ID, creation and update time (name and image stay empty) | Until the account is removed |
| `session` | Session token, account ID, creation, update and expiry time; IP address and user agent only with `KONTO_SITZUNG_IP_UA=1` | Deleted at sign-out, at a deletion request, or when an expired session is presented again; otherwise until the account is removed. Expiry is 30 days after the last renewal |
| `verification` | Pending sign-in codes (hashed), keyed by `sign-in-otp-<email address>`, or by `geraet-<account ID>` for browsers that signed in before (then also deleted when the account is removed); pending deletion codes (HMAC), keyed by account ID | Deleted when used, after five wrong attempts, or when expired at the next code check; codes expire after 10 minutes |
| `account` | Unused: sign-in has no passwords or external providers | — |
| `mitglied` | Profile: municipality, role, department; deletion request time | Until the account is removed |
| `bewertung` | Saved assessments: context, AI choice, answers, skipped question IDs, phase, current question, conversation (with the cut-off flag), catalogue including pinned measures, requested plans and drafts with their measure, context and optional team size, questionnaire version, revision, times, previous assessment ID and optional reminder date. Sending, cancellation, repeating or requesting account deletion clears the date. For lists the same row repeats these fields without conversation, catalogue and plans, plus the number of messages and measures and the status values. Selected measures retain municipality, department, level, title, category, description, current status, note, edit time and version token | Until the member removes the selection, the member or an admin deletes the assessment, or the account is removed |
| `einwilligung` | Account ID, text version, time of first consent to that version | Until the account is removed |
| `organisation`, `zugehoerigkeit` | Name, visibility mode, creator as admin, details about the municipality (size, structure, initiatives), time of the last reminder, highest participation shown in anonymous mode, member IDs with their unit and whether they started a check for the organisation (no time) | Membership ends on leaving or account removal. Dissolving the organisation or removing its admin account deletes the organisation and related records |
| `einladung` | Recipient email, organisation ID, random link ID and expiry | Consumed at acceptance, replaced on resend, expires after seven days and purged on the next six-hour cleanup |
| `einheit` | Unit name, number of invited people, random invitation link and its expiry, highest participation shown in anonymous mode | Until the admin deletes the unit or the organisation ends. In anonymous mode a removed unit is only hidden, until the change to named mode; links stop working after 90 days |
| `freigabe` | Organisation, member and assessment IDs, sharing time, questionnaire version, level, answers, and in named mode the catalogue | Removed on withdrawal, leaving, deleting the assessment, requesting account deletion, changing an anonymous organisation to named mode or dissolving the organisation |
| `anonyme_gruppe`, `bewertung.bindung` | Organisation and assessment IDs, topic and random group ID; how an assessment was first shared. No answers | Group entries end with the organisation or assessment and outlive a withdrawal, so that averages cannot be compared to single out a member. The binding ends with the assessment |
| `kommunal_cache` | Public data per municipality key; no user data | Replaced after 24 hours |
| `nutzung` | Calendar day, fixed event name (including the result duration range), signed-in yes/no, count | No automatic expiry |

Organisation membership alone shares nothing. In named mode the organisation
admin sees the sharing member's email, time, answers, recomputed scores and
catalogue snapshot. Later changes, chat, source documents, implementation
materials, tracking status and notes stay private. In anonymous mode the admin
receives only means per unit and for the organisation, built from [fixed groups of
three contributors](architecture.md#anonymous-averages), and participation per unit
in steps of three. In named mode participation is exact. The admin cannot contribute. Changing to named
mode deletes all anonymous contributions. This is
anonymity in the organisation view. The database retains a member link so the
application can enforce one contribution per member and honour withdrawal. These
roles confer no platform admin access.

A member deletes their account with an emailed code. All sessions end at once,
and the account with everything above is removed 30 days later, unless the
member signs in and restores it. Admins can remove a marked account at once.
The removal timer runs at start and every six hours. Backups keep deleted data
as long as the operator's backup retention.

With `KONTO_SITZUNG_IP_UA` unset, the server clears IP addresses and user agents
that existing sessions stored, once at each start. Nothing in the application
reads them; the admin pages use only session times.

## Consent at sign-in

With `KONTO_EINWILLIGUNG=1`, `/anmelden` shows a checkbox for the privacy policy
and terms that exist in the content folder. Every sign-in, including the first
one that creates the account, needs it. The browser sends the text version the
page showed, and the server refuses the sign-in before checking the code when
that version is missing or no longer current. When neither text exists, nobody
can sign in and the start log says so.

The text version is one entry per existing file, such as
`datenschutz.md:3f2a… nutzungsbedingungen.md:9c41…`: the file name and the first
16 hex digits of the file's SHA-256. Compare it with
`sha256sum inhalte/datenschutz.md inhalte/nutzungsbedingungen.md`, and keep
every published version of the texts, for example in the content repository's
history. The `einwilligung` table keeps the time of the first consent per member
and version:

```sql
SELECT u.email, e.fassung, e.erteilt_am
FROM einwilligung e JOIN "user" u ON u.id = e.user_id
ORDER BY e.erteilt_am;
```

## Logs

The application writes to standard output and standard error; retention
depends on the container runtime or log collector.

| Log | Contents |
| --- | --- |
| Start | Content folder and product name, a missing proxy header, missing content files, AI provider and model, missing account settings, consent text version, removed accounts and cleaned sessions |
| `KI-Nutzung` per provider call | Route, provider, model, token counts, stop reason, duration. No prompts, answers, names or addresses |
| Errors | Database and mail errors with their messages. Failed database queries appear with their SQL text but without the values, such as conversations, addresses or session tokens; AI provider errors with HTTP status, error codes and request ID, never with the provider's message or text from the request or reply; municipal politics fetch failures name the municipality key |

Next.js does not log requests in production.

## Error reports

Only with `SENTRY_DSN`. The server sends errors from rendering and route handlers
and every `console.error` (the errors in the table above) to the configured Sentry
project. A report holds the error message with SQL and email addresses removed,
the stack trace with nearby code lines, the URL without query string, the HTTP
method, and the server's runtime and host details. It holds no user, IP address,
cookies, headers, request or response bodies, answers, conversation or AI
prompts, and the IDs of invitation links are removed from page addresses. Browsers never contact Sentry. Retention and the storage region follow
the operator's Sentry settings. Details: [error reports](deployment.md#error-reports). The operator's reverse proxy
usually does, with IP addresses and URLs; `/api/kommunaldaten` URLs contain the
municipality name.

## Operator tasks

These are not handled by the code and belong in the operator's privacy policy
and processes:

- The privacy policy text in `inhalte/datenschutz.md`, the terms in
  `inhalte/nutzungsbedingungen.md`, and an imprint (for example as a footer link).
- The legal basis for accounts and usage counts, retention of the counts, and whether consent is needed.
- Whether storing the assessment in `sessionStorage` needs consent under § 25 TDDDG.
- Data processing agreements with the hosting, mail, AI and error reporting
  providers, and any transfers to third countries.
- Encryption at rest, reverse proxy log retention, and backup retention.
