# Stämmer siffrorna?

Checks numerical claims in Riksdag speeches (or any pasted Swedish text) against official statistics. A model extracts the claims and picks the table; plain code fetches the cells, does the arithmetic and gives the verdict. A Next.js app on port 3001 that builds on [litmus](https://github.com/ajweeks/litmus) (`litmus/lib/*`: model providers, key handling, the web-search verifier and quote checking), pinned to a release tag in `package.json`.

```bash
npm install
npm run ingest                 # Riksdag speeches 2025/26 → data/raw/
npm run catalogue              # SCB table list → data/catalogue/ (see scripts/catalogue.ts for metadata/value options)
npm run dev                    # http://localhost:3001, paste an Anthropic key in the sidebar
ANTHROPIC_API_KEY=… npm run check -- HD0978-20   # CLI: check one speech (or --file notes.txt, --search name)
npm test                       # offline
```

## Pages

- `/`: speeches with search and party/date filters, or a pasted text. Run checks (several at once), read the errors in the text, and see every claim at a click.
- `/claims`: the claim database, with full evidence (query, trace, models, cost), reviewer labels and CSV/JSON export.
- `/om`: verdicts, sources, models and API keys.

## Publishing read-only

```bash
npm run build && SIFFROR_READONLY=1 npm start
```

With `SIFFROR_READONLY=1` the check and label routes return 403, the pages hide keys, run buttons, the text tab and the labelling form, the list shows only checked speeches, and pasted texts are never served. The server needs `data/raw/` (the speeches) and `data/siffror.db` (the runs), or `SIFFROR_DATA_DIR` / `SIFFROR_DB_PATH` pointing at them. No API keys are needed.

## More

`project-brief.md` is the brief, `DECISIONS.md` the decision log (read it before changing behaviour), `CLAUDE.md` the map for agents.
