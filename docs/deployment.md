# Deployment and operations

The application needs Node.js 22. Member accounts additionally need PostgreSQL;
without account settings it needs no database or persistent volume. The
repository Dockerfile builds a standalone Next.js server, runs as the `node`
user, and listens on `0.0.0.0:3000`.

## Runtime configuration

| Variable | Purpose | Required |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Anthropic key for category explanations, advice, and catalogue | One provider key for AI features |
| `OPENAI_API_KEY` | OpenAI key for the same AI features | One provider key for AI features |
| `MISTRAL_API_KEY` | Mistral key for the same AI features | One provider key for AI features |
| `AI_MODEL` | Model ID at the chosen provider, for example `claude-sonnet-4-6`; no built-in default | For single-provider configuration |
| `AI_PROVIDER` | `anthropic`, `openai` or `mistral`; selects the default, see the two modes below | No |
| `AI_EFFORT` | Effort level passed to the provider unchanged; blank uses the provider default | No |
| `AI_MODEL_MISTRAL`, `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI` | Enable provider selection and set the model for each offered provider | For provider selection |
| `AI_EFFORT_MISTRAL`, `AI_EFFORT_ANTHROPIC`, `AI_EFFORT_OPENAI` | Effort for the matching provider-specific model | No |
| `APP_SERVER_LOCATION`, `AI_STORAGE_MISTRAL`, `AI_STORAGE_ANTHROPIC`, `AI_STORAGE_OPENAI` | Public location labels in German for the app server and storage at each provider | No |
| `DATABASE_URL` | PostgreSQL connection string | Only for accounts |
| `BETTER_AUTH_SECRET` | Signs sessions and hashes codes; at least 32 random characters (`openssl rand -base64 32`) | Only for accounts |
| `BETTER_AUTH_URL` | Public URL without trailing slash, for example `https://kompass.example.org` | For accounts in production |
| `MAILERSEND_API_KEY` | MailerSend API token for sign-in and deletion codes | Only for accounts |
| `MAIL_FROM` | Sender address verified in your MailerSend account; no production default | For accounts in production |
| `MAIL_FROM_NAME` | Sender display name; defaults to the product name in `betreiber.json` | No |
| `TRUSTED_PROXY_IP_HEADER` | Header that the reverse proxy replaces with the client IP, for example `x-real-ip`. Blank means no header trust, so all clients share rate limits; see [Proxy trust and AI limits](#proxy-trust-and-ai-limits) | No, but set it behind a proxy |
| `KI_GLOBAL_MAX_REQUESTS` | Process-wide AI request budget per 15 minutes; defaults to 1,200 | No |
| `KI_MAX_PARALLEL` | Active provider requests per process; defaults to 8. Further requests wait up to 90 seconds for a free slot | No |
| `KI_IP_MAX_REQUESTS` | AI requests per 15 minutes without login per client IP (or shared anonymous identity); defaults to 120. Raise it for [workshops](#workshops-and-load-test) | No |
| `ADMIN_EMAILS` | Comma-separated addresses with access to `/admin` | No |
| `KONTO_EINWILLIGUNG` | `1` makes every sign-in require consent to the privacy policy and terms in the content folder, stored per text version; see [consent at sign-in](privacy.md#consent-at-sign-in) | No |
| `KONTO_SITZUNG_IP_UA` | `1` stores the IP address and user agent with each session, as Better Auth does by default. Unset, sessions store neither and the server clears earlier values at start | No |
| `KOMPASS_INHALTE_DIR` | Folder with the operator's texts, product name and footer; defaults to `inhalte/`. See [operator content](content.md) | No |
| `SENTRY_DSN` | Turns on [error reports](#error-reports) from the server to this Sentry project | No |
| `SENTRY_ENVIRONMENT` | Environment name in the reports; defaults to `production` | No |
| `SENTRY_RELEASE` | Release name in the reports, for example the deployed commit; blank sends none | No |
| `SENTRY_TRACES_SAMPLE_RATE` | Share of requests sent as performance traces, from `0` to `1`; blank sends none | No |
| `PORT` | Listening port | Container defaults to `3000` |
| `HOSTNAME` | Listening interface for the standalone server | Container defaults to `0.0.0.0` |

AI features stay off until a provider key and matching model are set. While off,
advice endpoints return HTTP 503 with `AI_UNAVAILABLE`. At start the server logs
`KI aktiv: <provider>, Modell <model>.`, or `KI deaktiviert. Fehlende
Einstellungen: …` when some AI settings are present but incomplete. See
[AI provider and model](#ai-provider-and-model).

Accounts turn on only when the database, secret, valid HTTPS public origin,
MailerSend settings and explicit sender address are all present in production.
Sign-in and deletion emails use the configured public origin, including in test
deployments. If `DATABASE_URL` is set but other settings are missing, the server
logs which ones at start. Changing `BETTER_AUTH_SECRET` signs everyone out and
invalidates pending codes.

Pages check feature availability at request time. The same image can therefore
run with or without AI settings or accounts. Set secrets only in the runtime
environment; the build needs no secrets or build arguments. Restart or redeploy
after changing variables. Changing keys does not require an image rebuild.

## AI provider and model

For **provider selection**, set a key and the corresponding `AI_MODEL_<PROVIDER>`
for every provider you want to offer. For instance, set `MISTRAL_API_KEY` with
`AI_MODEL_MISTRAL` and `ANTHROPIC_API_KEY` with `AI_MODEL_ANTHROPIC`. Each
model has its own optional `AI_EFFORT_<PROVIDER>`. As soon as one scoped model
is set, the app ignores `AI_MODEL` and `AI_EFFORT`. Keys without scoped models
stay inactive. Models without keys are omitted and logged at startup.

`AI_PROVIDER` preselects a provider for new assessments. If it is unavailable,
AI stays off. Without it, the first complete pair in the order Mistral,
Anthropic, OpenAI is preselected. Users can always choose “Ohne KI”.
Existing assessments resume only with their saved provider. A missing or
unavailable choice pauses AI until the user chooses one.

In either mode, set `APP_SERVER_LOCATION` to the app server location and
`AI_STORAGE_<PROVIDER>` to the storage region for each provider, for example
`EU` or `USA`. These public labels appear on the home page and in the check.
Blank labels are omitted. Verify them against hosting, endpoint and workspace
settings before enabling providers. They describe storage and do not restrict
processing, routing or subprocessors. Keep the operator's privacy policy and
home page in sync.

For **one provider** without any scoped model, the original settings still apply.

- `AI_PROVIDER` selects the provider. Without it, the first provider whose key
  is set is used: Anthropic, then OpenAI, then Mistral.
- `AI_MODEL` is passed to the provider unchanged, for example
  `claude-sonnet-4-6`. The application has no default model; choose one that
  your provider account offers.
- `AI_EFFORT` is optional and passed unchanged, to Anthropic as
  `output_config.effort`, to OpenAI as `reasoning.effort` and to Mistral as
  `reasoning_effort`. Not every model accepts every level; an unsupported value
  makes provider requests fail.

Mistral requests use Mistral's Chat Completions API, which has no built-in web
search (Mistral offers it through its Agents and Conversations APIs). Advice with
Mistral, as with OpenAI, therefore answers without web search. Reasoning models' thinking is not shown.

All three advice routes use the selected provider’s model. Models that think or reason before
answering spend part of the output token limit (4,000, 12,000 and 32,000 tokens) on
it. After changing the model or effort, check explanations, follow-up questions
and catalogues. Roll back by restoring the previous values and restarting.

### Prompt caching

Chat and catalogue requests begin with the same advice prompt, unchanged across requests, routes and users. Anthropic requests mark it for
caching, and chat requests also cache the conversation for the next turn. OpenAI
caches prompt prefixes of 1,024 tokens or more automatically; requests share one
`prompt_cache_key`. Mistral caches long repeated prompt prefixes automatically. Cached input is billed at a fraction of the normal input
price. Cache entries expire after a few minutes without use, so the first
request after a quiet period writes the cache again.

### Token usage log

Every provider call logs one line when it ends, also when it is cancelled or
fails:

```text
KI-Nutzung {"route":"chat","anbieter":"anthropic","modell":"claude-sonnet-4-6","eingabeGesamt":15420,"cacheGelesen":15000,"cacheGeschrieben":300,"ausgabe":412,"ende":"end_turn","dauerMs":5321}
```

| Field | Meaning |
| --- | --- |
| `route` | `chat`, `katalog` or `erklaerung` |
| `eingabeGesamt` | All input tokens, including cached ones |
| `cacheGelesen` | Input tokens served from the cache |
| `cacheGeschrieben` | Input tokens written to the cache; OpenAI may report 0, Mistral always reports 0 |
| `ausgabe` | Output tokens, including thinking or reasoning |
| `ende` | Provider stop reason. `max_tokens`, `max_output_tokens` or `length` means a truncated answer; `abgebrochen` or `fehler` means the call did not finish |
| `dauerMs` | Time from the request to the end of the answer |

Token fields are `null` when the call ended before the provider reported them.
The line contains no prompts, answers, names or keys. When caching works,
`cacheGelesen` covers most of `eingabeGesamt` for chat and catalogue requests
that follow each other within a few minutes. Read the lines with
`docker logs <container> 2>&1 | grep KI-Nutzung`.

## Build and run with Docker

Run these commands from the repository root. The build needs outbound access
for the Node base image and npm packages. Fonts are part of the repository.

```bash
docker build --tag verwaltungskompass:local .
docker run --detach --rm --init \
  --name verwaltungskompass-local \
  --publish 127.0.0.1:3000:3000 \
  verwaltungskompass:local
docker ps --filter name=verwaltungskompass-local
```

Once the container reports healthy:

```bash
curl --fail http://localhost:3000/-/healthz
docker logs --tail=100 verwaltungskompass-local
```

Open [localhost:3000/check](http://localhost:3000/check) and exercise the
assessment. To enable AI in this preview, add `--env-file .env.local` before
the image name in `docker run`. Stop and remove the preview with:

```bash
docker stop verwaltungskompass-local
```

The final image copies `.next/standalone`, `.next/static`, `public`, `inhalte/`,
and the SQL migrations in `drizzle/`. `src/lib/inhalte.ts` reads the
[operator content](content.md) from `inhalte/` in the server's working directory,
`/app` in the image, or from `KOMPASS_INHALTE_DIR`. Developer guides in `docs/`
are not runtime inputs.

Every push to `main` that passes the checks also publishes the image as
`ghcr.io/projecttogether/verwaltungskompass`, with the tags `main` and
`sha-<commit>`. Each [release](#releases) `vX.Y.Z` adds the tag `X.Y.Z` to its
commit's image. Pin the digest you tested in deployments: a release, for
example `…/verwaltungskompass:1.2.3@sha256:<digest>`, for production; `main`
suits test deployments.

If packaging a standalone server outside Docker, include those static assets
and `inhalte/` with the same relative paths. The reader returns an empty string
for an unreadable file, so a successful build or health response does not
establish that the content is present; the start log does.

### Verify packaged content

After building the image above, check the content files as the image's default
`node` user. This command needs no credentials and makes no provider requests:

```bash
docker run --rm --network none --entrypoint node verwaltungskompass:local -e '
  const fs = require("node:fs");
  for (const name of ["system-prompt.md", "knowledge-base.md", "katalog-quellen.json", "pruefhinweise.json", "betreiber.json", "startseite.json"]) {
    const file = "/app/inhalte/" + name;
    if (!fs.readFileSync(file, "utf8").trim()) throw new Error("Empty content file: " + file);
    console.log("Readable and nonempty: " + file);
  }
  for (const name of ["datenschutz.md", "nutzungsbedingungen.md"]) {
    const file = "/app/inhalte/" + name;
    let text = "";
    try { text = fs.readFileSync(file, "utf8"); } catch {}
    console.log((text.trim() ? "Optional, present: " : "Optional, missing (page hidden): ") + file);
  }
'
```

The command checks the five example files in the repository image, including
the source list that operators can omit. It also reports whether the optional
privacy policy and terms are present. The
[route integration tests](development.md#tests) separately verify that both
Markdown files reach chat and catalogue provider requests. Run both checks after
moving content files; the health endpoint alone does not cover content loading.

## Releases

Releases are named `vX.Y.Z` ([semantic versioning](https://semver.org)) and
made from `main`:

1. Merge a pull request that sets the version in `package.json` and
   `package-lock.json` (`npm version X.Y.Z --no-git-tag-version`).
2. Publish the release on that commit:
   `gh release create vX.Y.Z --target <full commit hash> --generate-notes`
   (`--target` needs the full hash).
3. The [release workflow](../.github/workflows/release.yml) publishes the image
   that the checks built for the commit as `X.Y.Z`, with the same digest as
   `sha-<commit>`. It waits up to 30 minutes for the checks to pass on `main`.

Tags that are not `vX.Y.Z` or not on `main`, and pre-releases, publish nothing.
**Actions → Release image → Run workflow** with a release tag publishes its
image again.

## Hosting

The image runs on any host with Docker. Set the runtime variables, use the
image's health check, and put a reverse proxy in front that terminates HTTPS.
Port 3000 does not need public exposure. For separate rate limits per client,
the proxy must replace a header with the client's address; see
[proxy trust and AI limits](#proxy-trust-and-ai-limits).

## Member accounts

Accounts are optional and can be enabled later without rebuilding the image.

1. **Database.** Run PostgreSQL next to the application, reachable only from
   it, and use its connection URL as `DATABASE_URL`. Configure
   scheduled PostgreSQL backups, retention and protected off-host storage, and
   test a restore. Verify which volumes any server snapshot actually includes.
   Take a `pg_dump` before risky migrations as well.
2. **Settings.** Set the variables from [runtime configuration](#runtime-configuration)
   as runtime variables only. Use a new `BETTER_AUTH_SECRET` per environment.
3. **Email.** Verify your own sender domain/address in MailerSend and set
   `MAIL_FROM` explicitly. Use a token with email sending access only.
4. **Deploy.** At start the server applies pending migrations from `drizzle/`
   and logs `Datenbankmigrationen angewendet.` It waits at most 15 seconds for
   this. If the database is unreachable, the error is logged, account pages
   fail, the assessment keeps working, and migration is retried in the
   background (at most every minute) until it succeeds.
5. **Admins.** List admin addresses in `ADMIN_EMAILS`, redeploy, sign in at
   `/anmelden`, and open `/admin`.

Accounts marked for deletion are removed 30 days later by a timer in the server
process, at start and every six hours. With several replicas each runs it; the
removal is idempotent. Migrations at start assume one replica during deploys.

Login sessions last 30 days and are stored in the database, so deployments and
restarts keep members signed in. They store no IP address or user agent unless
`KONTO_SITZUNG_IP_UA=1`; nothing in the application uses them. With
`KONTO_EINWILLIGUNG=1`, `/anmelden` asks for consent to the privacy policy and
terms; put both texts in the content folder first, or nobody can sign in. Admin rights additionally need a sign-in from
the last 24 hours; `/admin` asks older sessions for a new code. Rate-limit
counters live in process memory and reset on restart.

### Test environment

Run a second deployment of the same image with its own PostgreSQL, its own
`BETTER_AUTH_SECRET`, and
`BETTER_AUTH_URL=https://kompass-test.example.org` (or the chosen test
domain). Never point test and production at the same database. Test sign-ins
send real emails through MailerSend.

## Security headers

`next.config.js` sends these with every response: a Content-Security-Policy
with `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
`form-action 'self'` and `img-src 'self' data: blob:`, plus `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`
and a `Permissions-Policy`. `X-Powered-By` is off. The image rule keeps Markdown in
AI replies from loading images from other hosts. The policy has no `script-src`
yet: Next.js needs per-request nonces and dynamic rendering for that. Do not
embed the app in frames on other sites; `frame-ancestors` blocks it. Check the
headers after deployment with `curl -sI https://<domain>/`.

## Health checks

`GET /-/healthz` returns HTTP 200, `Cache-Control: no-store`, and JSON containing
`status: "OK"` and an ISO timestamp. It makes no provider calls and checks no
credentials, AI files, or the database.

The Docker check calls this route on loopback every 30 seconds, with a
five-second timeout, a 20-second start period, and three retries. Its fetch has
a four-second timeout. A healthy container means the app process responds;
exercise the assessment and enabled AI features separately after deployment.

## Error reports

With `SENTRY_DSN` set, the server reports errors to [Sentry](https://sentry.io):
errors that Next.js catches while rendering or in route handlers, and every
`console.error` call, which is how the app records the failures it handles (AI
provider errors, failed account requests, database migrations). Without
`SENTRY_DSN` the SDK is not loaded. Browsers never contact Sentry.

Reports contain the error message, the stack trace with nearby code lines, the
URL without query string, the HTTP method, and the server's runtime and host details. They contain no user, IP
address, cookies, headers, request or response bodies, query strings, database
parameters, local variables, AI prompts or replies, or console breadcrumbs.
Before sending, `src/lib/sentry-config.ts` removes SQL that Drizzle appends to
query errors and replaces e-mail addresses with `[E-Mail]`. Of a `console.error`
call only the text arguments go along; a call without an error object appears
as an error titled `console.error: <text>`. AI requests cancelled by the visitor
are not reported.

Choose the Sentry region where the data may be stored, and name the error
reporting service as a recipient in the privacy information (see
[data storage and privacy](privacy.md#error-reports)). `SENTRY_ENVIRONMENT`
separates test deployments from production. The server code is not minified
(`experimental.serverMinification` in `next.config.js`), so stack traces show
the app's function names without uploaded source maps. Performance traces stay
off unless `SENTRY_TRACES_SAMPLE_RATE` is set; they record request and provider
timings, with the same exclusions.

## Sessions, data, and updates

Questionnaire context, answers, results, conversations, and catalogues are kept
in the browser's `sessionStorage` under `kompass_sitzung`. A reload in the same tab
restores them; closing the tab discards them. Deployments do not affect them.

AI requests send municipal context, official base data, and assessment evidence to
the configured provider, Anthropic, OpenAI or Mistral. With Anthropic, chat and
catalogue requests can also run Anthropic's web search, which may incur search
charges. Queries can name the municipality. The server itself requests public municipal
politics data from Wikidata and, for municipalities with an OParl system, from
their council information system; these requests contain only the municipality
key or the system's paper list URL. Chat and catalogue requests also send
conversation content. Catalogue requests include the operator's source list
and any previous measures without their sources. OpenAI requests set `store: false`, so responses are not kept for
retrieval through the API. Application memory behavior does not describe the
provider's retention policies. With `SENTRY_DSN` set, the server also sends
[error reports](#error-reports) to Sentry.

Before the first AI request, the start page and the first step of `/check`
say that progress stays in the browser tab and what AI features send to which
provider. [Data storage and privacy](privacy.md) lists every place data is
stored, with retention, as input for the operator's privacy policy.

Signed-in members' assessments, profiles, accounts, and sessions are stored in
PostgreSQL. Signing out clears the state of the tab that signs out; other open
tabs keep their state but stop saving. See
[architecture](architecture.md#member-accounts) for saving and deletion rules.

Advice routes are rate limited by shared anonymous identity or trusted client IP,
by signed-in account, and by a process-wide budget. Code requests are limited by
shared identity or trusted IP and by email address (5 per 10 minutes, 20 per
day). Account and admin routes require a session. Each account may store 200
assessments in at most 20 MiB of database space and save 240 times per 15
minutes. The limit counts states and progress notes, not the small overview copy
of each assessment (usually below 1 KB). See [proxy trust and AI limits](#proxy-trust-and-ai-limits).

Deploy code and AI content changes from Git. Roll back by deploying a previous
commit or image.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| AI endpoint returns 503 | The selected key and model are set, the browser sends the provider ID and the process has restarted; see the `KI deaktiviert` start log |
| AI endpoint returns 500 after changing settings | `AI_MODEL` exists at the chosen provider and accepts `AI_EFFORT`; the server log shows the HTTP status, error code and request ID, and the provider's console the rest |
| AI endpoint returns 500 | Provider credentials, connectivity, provider response, and server logs |
| Docker COPY reports missing content files | `inhalte/` is committed and included in the build context |
| Advice loses its expected context, or the name or footer is neutral | Server log for `Inhalte unvollständig`; the files exist in `/app/inhalte/` and are readable by the `node` user |
| The home page shows only the start | Server log for `Startseite:`; `startseite.json` exists and is valid, see [operator content](content.md#startseitejson) |
| Catalogue refresh fails | The previous catalogue remains available; retry after resolving the request failure |
| Many people in one room get "nicht verfügbar" | AI requests answer 429: see [workshops and load test](#workshops-and-load-test) |
| Proxy reports no available server | Container logs, listening port, and image health status |
| No sign-in link appears | Server log line `Konten deaktiviert. Fehlende Einstellungen: …` |
| `/anmelden` says sign-in is not possible | `KONTO_EINWILLIGUNG=1` without `datenschutz.md` or `nutzungsbedingungen.md`; see the start log |
| `/datenschutz` or `/nutzungsbedingungen` answers 404, links missing | The file is missing or blank in the content folder; the start log names it |
| Account pages fail after deploy | Server log for `Datenbankmigration fehlgeschlagen`, database reachability from the container |
| Sign-in codes do not arrive | Server log for MailerSend errors, MailerSend activity, spam folder; each address gets 5 codes per 10 minutes and 20 per day, and the same again in browsers that signed in to it before. If someone used up the codes, sign in from such a browser; restarting the app resets the counts |
| Saving shows "Speicherplatz voll" | The account reached 200 assessments or 20 MiB of stored states; the member deletes older assessments |
| Saving answers with 403 `HERKUNFT` | `BETTER_AUTH_URL` matches the browser Origin, including scheme and port |

## Proxy trust and AI limits

By default, forwarded headers are ignored. Anonymous AI visitors share a limit
of 120 requests per 15 minutes; signed-in members receive 240 per account. Better
Auth uses its shared per-endpoint limiter when no trusted IP header is configured.
This also applies under direct `next start`, since incoming forwarded headers
are not proof that a request passed through a trusted proxy. The shared default
lets one client lock everyone out: 30 code requests per 10 minutes block sign-in
for all addresses, and 120 AI requests per 15 minutes block anonymous AI. Set a
trusted header for public deployments; without one, a production server warns at
start.

For per-IP counters behind a reverse proxy:

1. Make the application port reachable only from that proxy, not from the public
   network or untrusted containers.
2. Configure the proxy to replace a chosen header, such as `X-Real-IP`, with one
   actual client IP. Remove any incoming copy. Do not pass through a supplied
   value or append a comma-separated chain. If using several proxies, establish
   this guarantee at the final proxy using its own trusted-upstream configuration.
3. Set `TRUSTED_PROXY_IP_HEADER=x-real-ip` and restart. The same opt-in controls
   AI and Better Auth. Then [verify the header](#verify-the-trusted-header), and
   check that direct access to the application port fails.

Missing, invalid or multi-value IPs share an unknown-client counter. IPv6
clients count per /64 network, as in Better Auth, so one host cannot rotate
addresses within its network; IPv4-mapped addresses count as IPv4. Neither `Host` nor `X-Forwarded-Host` determines
allowed account origins; the full Origin must match `BETTER_AUTH_URL` exactly,
including scheme and non-default port. The configured account URL must use HTTPS
in production.

Each process additionally accepts at most 1,200 AI requests per 15 minutes and
8 simultaneous provider calls by default. When all slots are taken, a request
waits for up to 90 seconds and answers 429 only after that, or earlier when the
browser gives up. A free slot goes to the waiting client (IP address) with the
fewest running calls, in turn when equal, so one address cannot queue ahead of
everyone else. Without a trusted IP header all visitors count as one client and
wait in arrival order. The limits can be lowered or raised with
`KI_IP_MAX_REQUESTS`, `KI_GLOBAL_MAX_REQUESTS` and `KI_MAX_PARALLEL`; see
[workshops and load test](#workshops-and-load-test). Invalid values retain defaults.
Requests already rejected by their identity limit do not consume the shared
budget. Provider calls have a 120-second timeout and SDK retries are disabled;
the catalogue UI still has its bounded retry policy.

Counters and slots are shared within one server process and reset on restart.
For several replicas, enforce a shared edge limit. Configure provider spend
limits and alerts independently; request counts do not constitute a financial
budget. Set proxy body and connection timeouts too. AI bodies are bounded to
128 KiB while reading; auth/profile/deletion bodies and admin forms to 16 KiB,
and saved assessments to 4 MiB. Oversized bodies return 413 before JSON parsing.

The browser sends a recent history of at most 40 messages and 40,000 characters,
with at most 20,000 characters per message. Full saved conversations are retained.
Context fields allow 300 characters. Schema and canonical answer validation run
before any provider call.

### Verify the trusted header

This check needs accounts enabled; otherwise every request returns 404. Better
Auth allows each client three requests per 10 seconds on
`/api/auth/change-password`, a path this application does not use, so the check
affects nobody for longer than that. Send four requests, each with a different
forged `X-Real-IP`:

```bash
URL=https://kompass.example.de
for i in 1 2 3 4; do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST "$URL/api/auth/change-password" \
    -H "content-type: application/json" -H "origin: $URL" \
    -H "X-Real-IP: 203.0.113.$i" --data '{}'
done
```

Within 10 seconds, send the same request once from another network, such as a
phone hotspot or another server.

| Result | Meaning |
| --- | --- |
| `400 400 400 429`; other network `400` | Forged headers are ignored, and each client has its own counter |
| `400 400 400 429`; other network `429` | The application does not use the header: the variable is missing, or the application was not restarted |
| Four times `400` | Forged headers reach the application: clear the variable and restart |

Without accounts, use the AI limit instead; AI must be enabled. Requests to
`/api/erklaerung` with the body
`{"orgName":"X","kategorie":"personal","antworten":{}}` are answered without a
provider call. Send one more than the limit (121 with the default
`KI_IP_MAX_REQUESTS`), each with a different forged `X-Real-IP`. The last must
return 429, and a request from another network must still return 200. This
blocks your own address from AI for 15 minutes. If the application does not use
the header, it blocks anonymous AI for every visitor for that time.

## Workshops and load test

In a workshop, many people use the app at the same time, usually from one
office IP address. Each person sends about nine AI requests: five category
explanations at once when the results appear, the first chat reply and
catalogue together, then a chat reply and a catalogue update per follow-up. The
defaults do not cover 40 people behind one address: their explanations alone use
200 of the 120 anonymous requests that address may send per 15 minutes.

Recommended settings for up to 40 simultaneous people:

| Setting | Value | Why |
| --- | --- | --- |
| `KI_IP_MAX_REQUESTS` | `600` | 40 people × about 9 requests, with room for retries |
| `KI_MAX_PARALLEL` | `32` | 200 explanations at once finish within the 90-second wait |
| `KI_GLOBAL_MAX_REQUESTS` | default (1,200) | Already above 360 requests |

Provider rate limits (requests and tokens per minute) apply on top; check your
provider account's limits for 32 parallel requests. Set the trusted proxy
header so that visitors outside the workshop keep their own counters.

[scripts/lasttest.mjs](../scripts/lasttest.mjs) simulates this: each user loads
the pages, requests the five explanations at once, starts the advice (chat and
catalogue together), sends one follow-up and updates the catalogue. All users
start together and run from the machine of the script, so they share its address:

```bash
node scripts/lasttest.mjs https://kompass.example.org --nutzer 40
```

Every AI request reaches the selected provider and costs money.
With provider-specific models, add `--anbieter mistral`, `--anbieter anthropic`
or `--anbieter openai` to select the provider.
`--ueber <s>` spreads the start, `--pause <s>` sets the reading time between steps
(default 5), and `--cookie '<Cookie header>'` sends a signed-in member's cookie
with every request, so member limits apply to that one account. The script exits
with 1 when a user did not finish. Watch the server meanwhile, for example with
`docker stats`, and the `KI-Nutzung` log lines.

Results with a local provider stub that answers explanations in 4 s, chat in 8 s
and catalogues in 20 s (40 users, all at once, 2 s between steps):

| Settings | Users finished | Explanations refused (429) | Slowest explanation |
| --- | --- | --- | --- |
| Previous version, defaults | 0 of 40 | 192 of 200 at once | — |
| Defaults | 0 of 40 | 80 of 200 (address limit) | 61 s, waiting for slots |
| `KI_IP_MAX_REQUESTS=600`, `KI_MAX_PARALLEL=32` | 40 of 40, no errors | 0 | 29 s |

Result against a small hosted deployment with the recommended settings and a
fast Anthropic model (40 users at once from one address, 5 s between steps),
December 2026: 27 of 40 users finished without errors in 138 s.

| Step | Requests | Failed | p95 | Slowest |
| --- | --- | --- | --- | --- |
| Page `/` | 40 | 0 | 1.6 s | 1.7 s |
| Page `/check` | 40 | 0 | 0.6 s | 0.7 s |
| Explanations (5 at once per user) | 200 | 0 | 23 s | 26 s |
| First chat reply | 40 | 0 | 43 s | 46 s |
| First catalogue | 40 | 11 (HTTP 500) | 57 s | 62 s |
| Follow-up chat reply | 29 | 0 | 23 s | 25 s |
| Catalogue update | 29 | 2 (HTTP 500) | 29 s | 33 s |

- No request answered 429 and no provider call failed. The median provider
  call took 4 s per explanation, 10 s per chat reply and 27 s per catalogue; the
  end-to-end times above also include waiting for a slot.
- The highest samples (about every 5 s) were 36% CPU and 292 MiB for the app
  container, and 9% CPU and 60 MiB for PostgreSQL.
- All 13 failures were catalogues the app rejected as invalid model output:
  10 stopped at the 8,000-token output limit and could not be parsed, and 3
  used an unknown category. The script does not retry. The browser retries a
  failed catalogue up to three times and keeps the last accepted catalogue, if
  any, when all attempts fail. Since then, the catalogue limit is 16,000 tokens,
  and a longer name of an area is accepted when its first word matches exactly
  one label.
- The test used 5.3 million input tokens (4.5 million read from the cache) and
  0.75 million output tokens.

After the fix, the same test against a local production build with the same
model, operator content and settings, December 2026: 40 of 40 users finished
without errors in 145 s. Server load was measured in the hosted run above.

| Step | Requests | Failed | p95 | Slowest |
| --- | --- | --- | --- | --- |
| Page `/` | 40 | 0 | 0.3 s | 0.4 s |
| Page `/check` | 40 | 0 | 0.2 s | 0.2 s |
| Explanations (5 at once per user) | 200 | 0 | 23 s | 25 s |
| First chat reply | 40 | 0 | 44 s | 45 s |
| First catalogue | 40 | 0 | 63 s | 75 s |
| Follow-up chat reply | 40 | 0 | 26 s | 27 s |
| Catalogue update | 40 | 0 | 28 s | 31 s |

- No request answered 429, no provider call failed, and every catalogue was
  accepted. Catalogues used up to 12,168 output tokens; 9 of 80 used more than
  the old limit of 8,000.
- The test used 6.1 million input tokens (5.3 million read from the cache) and
  0.84 million output tokens.

## Before promoting a hosted deployment

Publish operator-reviewed German privacy and imprint information in the
[content folder](content.md#privacy-policy-and-terms), describe provider
recipients and storage ([data storage and privacy](privacy.md)), and warn users
against entering confidential case data. Confirm processor, deletion and backup-retention responsibilities.
Source visibility alone does not satisfy these service obligations. Record
incident and credential-rotation evidence privately; do not copy secrets or
internal operational records into public documentation.
