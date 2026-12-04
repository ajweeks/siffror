# Stämmer siffrorna?

A tool for fact-checking numerical claims in Swedish parliamentary (Riksdag) speeches against official statistics.
An LLM extracts figures from each speech and picks the statistics table to check them against, which is compared against and displayed in the web interface.

Built on [litmus](https://github.com/ajweeks/litmus).

<img src="litmus-screenshot.png" width="1000" alt="litmus fact-checking a chat answer: claims are marked in the text, with verdicts in the margin">

**Try it live:** [siffror.ajweeks.com](https://siffror.ajweeks.com)


## How it works

1. **Extract.** A model extracts each numerical claim. Code then parses the number itself ("drygt 8 procent", "var femte", "1,2 miljoner").
2. **Find the table.** A keyword search over the table catalogues of SCB, Folkhälsomyndigheten, Konjunkturinstitutet and Eurostat gives a shortlist. A model picks a table and the exact cells.
3. **Compute.** The value is retrieved from the cell: a level, a change, a share, a ratio or a rank.
4. **Compare.** We compare the two figures at the precision the speaker used and gives a verdict: `stämmer`, `stämmer ungefär` or `stämmer inte`. A claim is `annan källa` when the figure comes from somewhere other than official statistics, and `ej kontrollerbar` when it can't be checked.
5. **Second check.** Before an error is shown, a stronger model tries to find a fair reading under which the speaker is right. If it can't confirm the error, the error is withdrawn.

See [technical.md](technical.md) to run it yourself.
