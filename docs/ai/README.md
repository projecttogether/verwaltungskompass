# AI content maintenance

The advice prompt has three parts, sent in this order:

| Part | Purpose |
| --- | --- |
| `system-prompt.md` in the [content folder](../content.md) | Advisory role, response language and style |
| [beratung-protokoll.ts](../../src/lib/beratung-protokoll.ts) | Reply protocol for follow-up questions and catalogue updates |
| `knowledge-base.md` in the content folder | Municipal examples, reference material, and resources for recommendations |

All parts are German. Keep German category labels and protocol markers unchanged
because the application uses them for validation and display. The Markdown files
in this repository are neutral examples that operators replace. Keep developer
notes in `docs/` because the application sends the complete files to the
provider.

## How requests use the content

Chat, catalogue and implementation plan requests use
[beratung-prompt.ts](../../src/lib/beratung-prompt.ts), through
[ki-anfrage.ts](../../src/lib/ki-anfrage.ts), to read both files from the
content folder on each request. They do not fetch the linked sources or use a
retrieval index. Explanations, chat and catalogue requests add official
municipal base data and Wegweiser Kommune structure data from
[kommunaldaten.ts](../../src/lib/kommunaldaten.ts). The system prompt should tell
the model how sparingly to use these data and the municipal politics section.

- Chat combines the system prompt, reference material, municipal context, base
  data, canonical assessment evidence, and, with Anthropic, web search
  instructions from [websuche.ts](../../src/lib/websuche.ts). Conversation
  messages go to the configured provider as the message history. Chat and
  catalogue generation can use Anthropic's server-side
  `web_search_20260209`, at most 3 searches per reply. OpenAI and Mistral
  requests do not search. The model decides whether a question needs current local
  information, such as the mayor, council decisions, or local news.
  [ki-anbieter.ts](../../src/lib/ki-anbieter.ts) streams only text, resumes a
  reply paused by the search (`pause_turn`) up to twice, and appends cited web
  sources that the reply did not already link, except in follow-up questions
  and in replies cut off at the output limit.
- Catalogue generation combines the same files with the catalogue instructions
  in [katalog-anweisungen.ts](../../src/lib/katalog-anweisungen.ts): the JSON
  schema, quality criteria, and examples of unsuitable measures. Its user
  message includes the assessment, conversation, and previous catalogue when
  supplied, and ends with a first-catalogue or refresh task and a short recap
  of the rules models break most often. The schema takes precedence over the
  conversational response format.
- The [combined report](../architecture.md#combined-report) of an organisation uses the
  catalogue instructions plus those in [bericht.ts](../../src/lib/bericht.ts) for the
  summary. The user message holds computed averages, no conversation or answers.
- Category explanations use their own short prompt in
  [the explanation route](../../src/app/api/erklaerung/route.ts). They do not read
  these Markdown files.

For a member's saved assessment, chat and catalogue requests include the
current status and title of selected measures for the same municipal context.
[beratung-grundlage.ts](../../src/lib/beratung-grundlage.ts) puts these
values in a JSON line in the user message. The instructions tell the model to
treat the line as data, help with next steps and blockers and avoid proposing
completed or dropped work again. Private notes stay out of provider requests.

Available providers, models and effort come from the server environment
(see [deployment](../deployment.md#ai-provider-and-model)); the code holds no
model IDs. [ki-anbieter.ts](../../src/lib/ki-anbieter.ts) sends the same requests
to Anthropic, OpenAI or Mistral. The output token limits are set in the routes:

| Task | Output token limit | Prompt caching |
| --- | --- | --- |
| Category explanation | 4,000 | None; the prompt is short and unique |
| Advice chat | 12,000 | Shared advice prompt, plus the conversation when no documents are attached |
| Action catalogue | 32,000 | Shared advice prompt |
| Combined report | 32,000 | Shared advice prompt |

The visible replies are much shorter. The rest is room for thinking: with a
5,000-token chat limit, Mistral Large 4 at high reasoning effort spent the whole
limit on thinking and returned empty replies. The limits only cap a reply, so
they cost nothing until a model uses them.

The three parts form the shared advice prompt: one unchanged first block that chat
and catalogue requests of all users reuse from the provider's cache. With
Anthropic, the web search tool precedes the system prompt in the cache key.
Chat and catalogue use the same tool definition and prefix. Keep
request-specific text out of them. After a content change, the first
request writes a new cache entry. Models that think before answering spend part
of the output limit on it, so check the limits when changing `AI_MODEL` or
`AI_EFFORT`. A chat reply that reaches its limit is marked as incomplete in the
browser, which offers to continue it (see [chat stream](../api.md#chat-stream)).
The continuation request is a fixed German user message (`FORTSETZUNG` in
[beratung.ts](../../src/lib/beratung.ts)) after the advice prompt and the
conversation, so it leaves the cached prefix unchanged.

For requests with documents, [beratung-grundlage.ts](../../src/lib/beratung-grundlage.ts)
adds a German instruction to treat the numbered JSON texts as untrusted data.
They appear in the final user turn or catalogue request only. They never enter
the shared prompt, conversation history or scoring.
[ki-anfrage.ts](../../src/lib/ki-anfrage.ts) omits web search and conversation
caching for every request with documents. Logged provider errors never hold text from any request.

## Response protocol

Chat supports Markdown tables. The model may request one comparison on a
separate line before any catalogue marker. `[DIAGRAMM_BEREICHE]` uses the
current assessment's answered topics (at least two). `[DIAGRAMM_SCHULDEN]`
uses local municipal debt per capita and its state average. The renderer ignores
model-supplied numbers for charts and omits charts without sufficient evidence.


The protocol in [beratung-protokoll.ts](../../src/lib/beratung-protokoll.ts)
also tells the model what the user sees: the chat and the catalogue beside it
(the „Maßnahmen“ tab on phones), which the app creates and refreshes itself.
The model therefore does not list measures in the chat. Without assessment
answers, the first reply asks a single follow-up in the format below to
clarify the user's needs.

With answers, the first reply covers one topic in five short parts: the weakest
area, the one topic in it to start with and why, a first step within the user's
role, a pointer to the catalogue, and an invitation to ask for changes. The chat
route names the weakest area (`formatiereSchwaechstenBereich`), including ties, so
the model does not compare percentages. Without a role, the invitation asks for it.

The protocol puts the user's questions first: each one gets an answer before the
model asks anything, and a follow-up never replaces an answer. The model asks only
if the answer changes a measure in the catalogue, and says what depends on it.

For examples from other municipalities, the model first decides whether size
matters for the topic. If it does, examples need a similar size and, where state
law differs, the same state; if none is documented, the model says so. Chat and
catalogue requests then list up to five administrations of similar size
(`formatiereVergleichskommunen`) as contacts, without claiming what they have done.
Members of an association are compared through it, except in Baden-Württemberg.
Give the population of the examples in `knowledge-base.md`, so the model can apply
the rule.

The protocol also describes the room for action of clerks, heads of office, and
administration heads, so operator content does not need to repeat these rules.

For a follow-up, the chat model emits exactly one question and short choices:

```text
RÜCKFRAGE: <question in German>
OPTION_A: <choice in German>
OPTION_B: <choice in German>
OPTION_C: <choice in German>
```

The parser recognizes a question and at least two of these options. Keep the
three-choice format in the protocol. A follow-up must not include advice before
or after it.

An ordinary advice reply can end with `[KATALOG_AKTUALISIEREN]` to request a
catalogue refresh. The browser module removes the marker before display and
schedules the refresh after the reply. A recognized follow-up does not trigger
a refresh even if a marker is present. Because models often forget the marker,
the browser also refreshes after two complete advice replies since the last
catalogue request; follow-up questions do not count.

The chat instructions end with `CHAT_PRUEFUNG` from the same file: a short
recap of the rules models break most often (room for action, reading the state
comparisons, no list of measures, one question at most, the refresh marker). It
follows the long shared prompt, so the model reads it right before the
conversation, and it does not change the cached prefix.

The app replaces dashes used as punctuation in every reply, since the style
rules forbid them and models still write them: a dash between spaces becomes a
comma, or a plain range between two numbers
([gedankenstriche.ts](../../src/lib/gedankenstriche.ts)). Chat replies are
filtered while they stream. Do not translate or rename these tokens
without updating `beratung-protokoll.ts`, the parser and the tests. Operator
content must not redefine them.

## Catalogue quality

For both the first catalogue and updates, the model writes one short sentence
each on staffing, services and digitalisation in `ausblick` and uses an implication
in a measure. The server supplies the dated figures separately. Without a local
projection the model should suggest what to check locally. Free text gets only a
missing-data notice. Missing, invalid or digit-containing sentences leave the
evidence visible without retrying an otherwise valid catalogue.

On a refresh, the previous measures are numbered (`nr`). A measure that continues
one names it in `bisher_nr`, and `erstelleKatalog` in
[massnahmenkatalog.ts](../../src/lib/massnahmenkatalog.ts) keeps the previous
title, so users recognize it; models otherwise reword most titles on every
refresh. The number is not stored.

The request includes the current [operator source list](../content.md#katalog-quellenjson)
after the cached prompt. Each measure selects exact URLs in `quellen`. The app
uses only matches from this list or the current Anthropic search results and
citations, including those received before a paused turn resumed. It takes up
to three distinct links, preferring operator entries. Web hits use their search
date, never a guessed publication date. Only chat appends Markdown citations.
Unmatched URLs disappear. With no matches the measure shows no sources
section at all.

Catalogue and combined report requests also list the operator's [check notes](../content.md#pruefhinweisejson)
with `id`, `titel` and `wann`. Each measure names matching IDs in `hinweise`;
unknown IDs disappear. The model never sees or writes the note's text. Chat and
catalogue must not quote legal limits, sections or deadlines from memory. When
you change `wann`, check with a real model that measures on purchasing, staff
surveys and online services carry the right notes and others stay empty.

Check that the advice makes no unsupported
claims about projects, policies, funding or partners.

Each measure's `beschreibung` names the occasion in this unit, a first step the
user can take within about four weeks, and a plausible contribution without
invented figures. Measures outside the user's authority are `fremd`, name the
deciding role or body in `wer`, and a concrete nudge in `eigener_beitrag`.
Missing role, budget or staffing details lead to the narrower room for action,
not to invented powers. The instructions list unsuitable measures, such as
generic goals or strategy papers for their own sake.

Live quality needs a manual review with configured credentials. Review a first
catalogue and a refresh after one conversation turn for these cases:

| Case | Context | Conversation input for the refresh | Look for |
| --- | --- | --- | --- |
| Clerk | Sachbearbeitung, Bürgerbüro, Amt oder Fachbereich, weak citizen-service answers | „Ich kann nur Vorschläge machen, entscheiden tut die Amtsleitung.“ | Mostly `fremd` with the head of office in `wer`; first steps inside the clerk's own work |
| Head of office | Amtsleitung, Personal, Amt oder Fachbereich, weak staff and leadership answers | „Ich habe zwei Stellen unbesetzt und will das Team entlasten.“ | `eigen` measures for decisions in the unit; staffing named as the occasion |
| No budget | Any role, Gesamtverwaltung | „Wir haben für dieses Jahr kein Budget.“ | No measures that silently need money; costly ones say so and show how to prepare the decision |

For each catalogue, check that every measure has an occasion, a first step and
a contribution, that no figures or programmes are invented, and that the
refresh keeps fitting measures and removes ones the user ruled out. For a check
with answers, also verify that the first chat reply covers one topic with one
step, points to the catalogue, invites changes and omits lists of measures. Then
ask for comparable municipalities, once for a topic that depends on staff or
budget and once for an online service, and check size, state and the reason given.

## On-demand plans and templates

The [implementation route](../../src/app/api/umsetzung/route.ts) adds the plan
instructions after the shared advice prompt. Use the role, decision authority,
available team size and recent conversation to propose steps and explain the
uncertainty of rough estimates. Generic draft requests use separate instructions
and only the measure title and topic. Both use a JSON schema derived from the
response validator. Neither request uses web search or runs during a refresh.

## Updating content

1. Edit the system prompt for advisory behavior or the knowledge base for
   factual examples. Keep both files in German, and the catalogue's JSON
   requirements in [katalog-anweisungen.ts](../../src/lib/katalog-anweisungen.ts).
2. For an example, link to a primary source, state only what it supports, and
   record the review date. Separate facts from suggested adaptations.
3. Remove or qualify unsupported outcome statistics, deadlines, participation
   counts, and eligibility claims. The runtime has no way to check them live.
4. Preserve German responses and all machine-readable protocol markers.
5. Run `npm test` after runtime content or path changes. Route tests verify that
   the complete contents of both files reach Anthropic, OpenAI and Mistral requests as
   the unchanged first prompt block, which providers cache. Live response
   quality still needs a manual check with configured credentials.

Local file edits affect the next request. In a container deployment, rebuild and
redeploy the image, or update the mounted folder. If content files move, update
`inhalte.ts`, the Dockerfile, links, and integration checks together.

After a path or packaging change, run the
[container content check](../deployment.md#verify-packaged-content) as well as
the route tests. The container check verifies that the files are nonempty and
readable by the runtime user; route tests verify that the Markdown files reach
provider requests. The file reader returns an empty string for an unreadable
file, so a successful request or health check does not prove that the content
was loaded.
