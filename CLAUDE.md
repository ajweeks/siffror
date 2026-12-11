# siffror: notes for agents

Read `DECISIONS.md` first: it records why things are the way they are, and lists open questions for AJ. Add a numbered entry when you change behaviour.

## Map

- `lib/pipeline.ts`: one speech → claims → evidence. Stages: `extract.ts` (LLM, quotes claims) → `numbers.ts` (parses the number phrase, no LLM) → `catalogue.ts` (BM25 table search) → `plan.ts` (LLM picks table and codes, all validated) → `stats.ts` / `scb.ts` / `pxweb1.ts` / `eurostat.ts` (cached, rate-limited fetches) → `compute.ts` → `compare.ts` (verdict, error-type probing). `webcheck.ts` is the trusted-web fallback; `review.ts` is the second check on every error. Proposal claims ("de vill skära ned 10 miljarder", `kind: "förslag"`) skip the tables: `proposals.ts` searches the proposer's motions and propositions, then the web fallback reads the party's own site.
- `lib/sources.ts`: source registry (structured APIs and trusted web domains).
- `lib/db.ts`: SQLite (runs, evidence, labels, other texts). `lib/riksdag.ts`: speeches from every recent session (2022/23 to today's; the id names the session). Other texts (debate articles, press releases, posts) carry `source.kind` and are shown with that label; the published site shows them only as excerpts of the checked sentences (`lib/excerpt.ts`), except press releases, posts and the government's own copies on regeringen.se (`showsWhole`).
- `lib/keys.ts`, `lib/mode.ts`, `lib/feedback.ts`, `lib/sourceLinks.ts`, `lib/version.ts`: API-key checks, read-only mode (`SIFFROR_READONLY=1`), reader reports, links to source data, and verdict versions.
- `app/api/*`: routes. `components/SiffrorApp.tsx` is the speech view (parallel check jobs, errors-only view), `ClaimCard.tsx` has the compact and full cards, `ClaimsPage.tsx` the database, `AboutPage.tsx` the Om page.
- `scripts/`: CLI (ingest, catalogue, check, recheck, pilot, baseline, eval). `test/`: offline tests (`npm test`).

## Rules

- The LLM never does arithmetic or decides tolerances; code does.
- The server never holds API keys: the browser sends `x-key-<provider>` headers, and the CLI reads the environment.
- User-facing text is Swedish. Don't show model, cost or timing in the speech view; that belongs in `/claims`.
- In read-only mode, nothing may call a model, serve a text marked private (`isPublicSpeech`) or write, except the rate-limited feedback route (`lib/feedback.ts`). Add a guard to any new route that does.
- No verdict that accuses a speaker is published without the second check (`lib/review.ts`); a failed review withdraws the error.
- Bump `PIPELINE_VERSION` (lib/version.ts) and note why there whenever a change can alter verdicts.
- New arithmetic goes into `StatQuery` and `compute.ts` as a declared operation (see `complement`), never as a model-side calculation.
- litmus is a git dependency pinned to a release tag (`package.json`, now `v0.2.0`). To use a litmus change: commit it there, bump its `version` and tag it (`git tag -a v0.x.y`), then run `npm install "litmus@git+https://github.com/ajweeks/litmus.git#v0.x.y"` (a plain `npm install` after editing the tag keeps the commit in the lockfile; if npm rewrites the spec to `github:…`, put the `git+https` form back). Don't edit `node_modules/litmus`.
- Verify with `npx tsc --noEmit -p .` and `npm test` (both offline).
