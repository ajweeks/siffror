# Stämmer siffrorna?

Fact-checks numerical claims in Swedish parlimentary (Riksdag) speeches against official statistics.
An LLM extracts the claims made in each speech, de-duplicates them, searches SCB and other primary sources, and presents any mismatches.

Built on [litmus](https://github.com/ajweeks/litmus).

**Try it live:** [siffror.ajweeks.com](https://siffror.ajweeks.com)

## How it works

1. **Extract.** A model extracts each numerical claim
2. **Find the table.** A keyword search over SCB's table catalogue (and Folkhälsomyndigheten, Konjunkturinstitutet and Eurostat) gives a shortlist. The model picks a table to query, 
3. **Compute.** The retrieved number is modified to match (summed, inverted, etc.).
4. **Compare.** The match is computed as one of the following: `stämmer`, `stämmer ungefär`, `stämmer inte`, `vilseledande`, `annan källa` or `ej kontrollerbar`. When a figure is wrong, it tests whether the speaker used the wrong year, population or measure.
5. **Second check.** Before an error is shown, an independent review looks at it again. If the review doesn't confirm it, the error is withdrawn. Claims that can't be found in a table can fall back to trusted web sources, and those verdicts are clearly marked as read on the web.

See [technical.md](technical.md) for details on how to run the site yourself.
