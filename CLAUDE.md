# siffror: notes for agents

Read `DECISIONS.md` first: it records why things are the way they are, and lists open questions for AJ. Add a numbered entry when you change behaviour.

## Map

- `lib/pipeline.ts`: one speech → claims → evidence. Stages: `extract.ts` (LLM, quotes claims) → `numbers.ts` (parses the number phrase, no LLM) → `catalogue.ts` (BM25 table search) → `plan.ts` (LLM picks table and codes, all validated) → `stats.ts` / `scb.ts` / `pxweb1.ts` / `eurostat.ts` / `kolada.ts` (cached, rate-limited fetches) → `compute.ts` → `compare.ts` (verdict, error-type probing). `webcheck.ts` is the trusted-web fallback; `review.ts` is the second check on every error. Proposal claims ("de vill skära ned 10 miljarder", `kind: "förslag"`) skip the tables: `proposals.ts` searches the proposer's motions and propositions, then the web fallback reads the party's own site.
- Debates: statements by two speakers that contradict each other are checked again together, each with the other in view (`lib/contradictions.ts`, `npm run debate`, `--joint`).
- Second extraction pass (`lib/statements.ts`): statements of fact without a number (`kind: "påstående"`, read on trusted web pages) and rhetorical moves (`kind: "retorik"`, verdict `retorik`, shown only after the second check confirms them). Techniques and their Swedish definitions are `TECHNIQUE_LABEL` in `lib/types.ts`.
- Media beyond the Riksdag: `lib/transcript.ts` turns a debate transcript into one text per speaker turn (`source.kind: "debatt"`, shared `debateId`, earlier turns as extractor context); `lib/article.ts` reads an article from its URL (local only); `lib/requests.ts` is the readers' request queue.
- The public record: `lib/repository.ts` decides what is public (no private texts, no stale verdicts, labels override) and builds party and person tallies and the facts database; `lib/openapi.ts` serves it as `/api/v1/*`, `lib/mcp.ts` as an MCP endpoint (`/api/mcp`), and `/llms.txt` describes both. Pages: `/` (HomePage), `/sok` (`lib/search.ts`: facets plus fuzzy match), `/partier`, `/personer/[key]`, `/debatt/[id]`, `/granska`, `/fakta`; the speech view moved to `/texter`. The site's name is `SITE_NAME` in `lib/site.ts`.
- `lib/sources.ts`: source registry (structured APIs and trusted web domains).
- `lib/db.ts`: SQLite (runs, evidence, labels, other texts). `lib/riksdag.ts`: speeches from every recent session (2022/23 to today's; the id names the session). Other texts (debate articles, press releases, posts) carry `source.kind` and are shown with that label; the published site shows them only as excerpts of the checked sentences (`lib/excerpt.ts`), except posts (`showsWhole`). Debate turns are texts too (`source.kind: "debatt"`).
- `lib/keys.ts`, `lib/mode.ts`, `lib/feedback.ts`, `lib/sourceLinks.ts`, `lib/version.ts`: API-key checks, read-only mode (`SIFFROR_READONLY=1`), reader reports, links to source data, and verdict versions.
- `app/api/*`: routes. `components/SiffrorApp.tsx` is the text view at `/texter` (parallel check jobs, errors-only view), `ClaimCard.tsx` has the compact and full cards, `ClaimsPage.tsx` the database, `AboutPage.tsx` the Om page.
- `scripts/`: CLI (ingest, catalogue, check, debate, recheck, pilot, baseline, eval, seed); `transcribe-debate.sh` turns a recording into a transcript with numbered voices (KB-Whisper + pyannote, local GPU) for `npm run debate --speakers`. `test/`: offline tests (`npm test`).

## Rules

- The LLM never does arithmetic or decides tolerances; code does. Fractions use the nearest-spoken-fraction band (`fractionBand`), comparisons without a figure only the direction (`compareDirection`).
- The server never holds API keys: the browser sends `x-key-<provider>` headers, and the CLI reads the environment.
- Use Canadian English for English code comments, identifiers and documentation. User-facing text is Swedish. Don't show model, cost or timing in the speech view; that belongs in `/claims`.
- In read-only mode, nothing may call a model, fetch a page, serve a text marked private (`isPublicSpeech`) or write, except the rate-limited feedback and request routes (`lib/feedback.ts`, `lib/requests.ts`). Add a guard to any new route that does.
- The published site never shows a whole text other than a Riksdag speech or a post (`showsWhole`): only the sentences holding a checked statement. The open API and MCP read only `lib/repository.ts` with `publicOnly`.
- No rhetorical move is shown without the second check either: `retorik` is in `NEEDS_REVIEW`, and anything short of "bekräftad" withdraws it.
- No verdict that accuses a speaker is published without the second check (`lib/review.ts`); a failed review withdraws the error.
- Bump `PIPELINE_VERSION` (lib/version.ts, "MAJOR.MINOR") and note why there whenever a change can alter verdicts: major when an existing verdict could now be wrong, minor when the change only adds (new statement kinds, new sources for what was not checked before).
- New arithmetic goes into `StatQuery` and `compute.ts` as a declared operation (see `complement`), never as a model-side calculation.
- litmus is a git dependency pinned to a release tag (`package.json`, now `v0.3.0`). To use a litmus change: commit it there, bump its `version` and tag it (`git tag -a v0.x.y`), then run `npm install "litmus@git+https://github.com/ajweeks/litmus.git#v0.x.y"` (a plain `npm install` after editing the tag keeps the commit in the lockfile; if npm rewrites the spec to `github:…`, put the `git+https` form back). Don't edit `node_modules/litmus`.
- Never show a share or average for a party or person below `MIN_CHECKED_FOR_RATES`, never rank parties or people, and never add up rhetoric per party or person.
- Never use "·" in user-facing text; separate metadata with `Meta` (space) or words. No arrows on links.
- Verify with `npx tsc --noEmit -p .` and `npm test` (both offline).
