# Technical

## Run it locally

```bash
npm install
npm run ingest       # Riksdag speeches 2022/23 to today → data/raw/ (rerun for the latest sittings)
npm run catalogue    # SCB table list → data/catalogue/ (see scripts/catalogue.ts for metadata options)
npm run dev          # http://localhost:3001; paste an Anthropic key in the sidebar
npm test             # offline
```

Keys stay in the browser, which sends them with each check. The server never stores them.

## Command line

The CLI reads `ANTHROPIC_API_KEY` (and other provider keys) from the environment.

```bash
npm run check -- HD0978-20              # check one speech; also --file notes.txt, --search name, --random seed
npm run recheck                         # list speeches whose verdicts are older than the current rules
npm run recheck -- --run [--limit 5]    # check them again
npm run pilot -- --n 50 --seed 1 --filter numeric [--full]   # sample speeches, extract, optionally check
npm run baseline -- --claims data/pilot/claims-20261106.jsonl --condition closed_book   # or web_search
npm run eval -- --compare a.jsonl,b.jsonl   # verdict distributions and agreement; without --compare, scores against labels
```

`check` takes `--extractor`, `--planner` and `--reviewer <model|none>`.

## Pages

- `/`: speeches with search and party and date filters, or a pasted text. Run checks (several at once), read the errors in the text, and see every claim at a click.
- `/claims`: the claim database, with full evidence (query, trace, models, cost), reviewer labels and CSV/JSON export.
- `/om`: verdicts, sources, models and API keys.
- `/synpunkter`: reader reports.

## Publishing read-only

```bash
npm run build && SIFFROR_READONLY=1 npm start   # serve locally
./start.sh                                      # build, serve and expose through a Cloudflare Tunnel
```

In read-only mode nothing calls a model and nothing is written, except reader reports ("Rapportera fel"), which are rate-limited. The pages hide keys, run buttons, the text tab and the labelling form; the list shows only checked speeches; texts marked private are never served, and other non-Riksdag texts are served only as the sentences holding a checked claim (`lib/excerpt.ts`). No API keys are needed. The server needs `data/raw/` (the speeches) and `data/siffror.db` (the runs).

| Variable | Effect |
|---|---|
| `SIFFROR_READONLY=1` | Read-only mode, as above |
| `SIFFROR_DATA_DIR`, `SIFFROR_DB_PATH` | Where the data and the database are, if not in `data/` |
| `SIFFROR_ADMIN_TOKEN` | Lets you read reader reports at `/synpunkter` on the live site |
| `SIFFROR_MIN_VERSION` | Treat verdicts from a major rules version below this as stale (default `MIN_VALID_MAJOR` in `lib/version.ts`) |

## More

`project-brief.md` is the original brief, `DECISIONS.md` the decision log and open questions (read it before changing behaviour), and `CLAUDE.md` the map for agents.
