# Stämmer siffrorna?


Fact-checks numerical claims in Swedish parlimentary (Riksdag) speeches against official statistics.
An LLM extracts the claims made in each speech, de-duplicates them, searches SCB and other primary sources, and presents any mismatches.

Built on [litmus](https://github.com/ajweeks/litmus).

**Try it live:** [siffror.ajweeks.com](https://siffror.ajweeks.com)

## How it works

1. **Extract.** A model quotes each numerical claim word for word (the quote is checked against the speech) and says what it is about.
2. **Find the table.** A keyword search over SCB's table catalogue (and Folkhälsomyndigheten, Konjunkturinstitutet and Eurostat) gives a shortlist. The model picks a table and the codes to query, and every code is checked against the table's metadata.
3. **Compute.** Plain code fetches the cells and does the arithmetic (sums, shares, changes). The model never calculates, and never decides how close is close enough.
4. **Compare.** Code gives the verdict: `stämmer`, `stämmer ungefär`, `stämmer inte`, `vilseledande`, `annan källa` (the figure comes from a source not covered here) or `ej kontrollerbar`. When a figure is wrong, it tests whether the speaker used the wrong year, population or measure.
5. **Second check.** Before an error is shown, an independent review looks at it again. If the review doesn't confirm it, the error is withdrawn. Claims that no table covers can fall back to trusted web sources, and those verdicts are clearly marked as read on the web.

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
./start.sh                     # the same, on 127.0.0.1:3001, behind the Cloudflare tunnel for siffror.ajweeks.com
```

With `SIFFROR_READONLY=1` the check and label routes return 403, the pages hide keys, run buttons, the text tab and the labelling form, the list shows only checked speeches, and pasted texts are never served. The server needs `data/raw/` (the speeches) and `data/siffror.db` (the runs), or `SIFFROR_DATA_DIR` / `SIFFROR_DB_PATH` pointing at them. No API keys are needed.

## More

`project-brief.md` is the brief, `DECISIONS.md` the decision log (read it before changing behaviour), `CLAUDE.md` the map for agents.
