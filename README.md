# Stämmer siffrorna?

Fact-checks numerical claims in Swedish parliamentary (Riksdag) speeches against official statistics.
A model finds the figures in each speech and picks the statistics table to check them against; code fetches the data, does the arithmetic and decides the verdict.

Built on [litmus](https://github.com/ajweeks/litmus).

**Try it live:** [siffror.ajweeks.com](https://siffror.ajweeks.com)

## How it works

1. **Extract.** A model lists each numerical claim, quoting the speech word for word. Code parses the number itself ("drygt 8 procent", "var femte", "1,2 miljoner").
2. **Find the table.** A keyword search over the table catalogues of SCB, Folkhälsomyndigheten, Konjunkturinstitutet and Eurostat gives a shortlist. A model picks the table and the exact cells, and code validates every code it chooses.
3. **Compute.** Code fetches the cells and computes the figure: a level, a change, a share, a ratio or a rank. The model never calculates.
4. **Compare.** Code compares the two figures at the precision the speaker used and gives a verdict: `stämmer`, `stämmer ungefär` or `stämmer inte`. A claim is `annan källa` when the figure comes from somewhere other than official statistics, and `ej kontrollerbar` when it can't be checked. When a figure is wrong, it tests whether the speaker used the wrong period, population or measure.
5. **Second check.** Before an error is shown, a stronger model tries to find a fair reading under which the speaker is right. If it can't confirm the error, the error is withdrawn.

Claims that no table covers can fall back to trusted web sources (government agencies and Riksdagen). Those verdicts are marked "Läst på webben", and they need a verified quote from a trusted page before they can call a speaker wrong.

See [technical.md](technical.md) to run it yourself.
