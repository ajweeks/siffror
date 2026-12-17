# Belagt

A public record of what Swedish politicians say, checked against official statistics and trusted sources.
It reads Riksdag speeches, debate transcripts, debate articles, press releases and posts, extracts the claims in them, checks each one, and publishes the verdicts by party, person and debate.

**Try it live:** [siffror.ajweeks.com](https://siffror.ajweeks.com)

Source: [github.com/ajweeks/siffror](https://github.com/ajweeks/siffror).

Built on [litmus](https://github.com/ajweeks/litmus).

<img src="belagt-screenshot.webp" width="1000" alt="Belagt's text view: 'Frankrike 104,7 procent' marked in Oscar Sjöstedt's speech in the euro debate, with a card beside it giving the verdict Stämmer inte against Eurostat's 112,6 procent">

## How it works

1. **Extract.** A model extracts each claim from the speech: figures, statements of fact without a number, proposals ("de vill skära ned 10 miljarder") and rhetorical moves. Code parses the number itself ("drygt 8 procent", "var femte", "1,2 miljoner").
2. **Find the source.** A keyword search over the table catalogues of SCB, Folkhälsomyndigheten, Konjunkturinstitutet, Eurostat and Kolada gives a shortlist, and a model picks a table and the exact cells. Proposals are looked up in the party's motions and propositions; statements without a number are read on trusted web pages.
3. **Compute.** Code derives the value: a level, a change, a share, a ratio or a rank.
4. **Compare.** The two figures are compared at the precision the speaker used: `stämmer`, `stämmer ungefär`, `stämmer inte` or `vilseledande`. A claim is `annan källa` when the figure comes from elsewhere, and `ej kontrollerbar` when it can't be checked.
5. **Second check.** Before an error or a rhetorical move is shown, a stronger model looks for a fair reading under which the speaker is right. If it can't confirm the finding, it is withdrawn.
6. **Debates.** When two speakers contradict each other, their claims are checked again together, each with the other in view. Recorded debates can be transcribed locally with numbered voices.

## On the site

- **Start, Sök, Partier, Personer:** the checked claims, searchable and grouped by party and person; each debate has its own page. Shares are only shown above a minimum number of checked claims, and nothing is ranked.
- **Granska:** readers can ask for a text to be checked, and report a verdict they think is wrong.
- **Fakta:** a database of the figures that have been looked up.
- **Open data:** the public record as a REST API (`/api/v1`), an MCP endpoint (`/api/mcp`) and `/llms.txt`.

Every verdict shows which rule version (`PIPELINE_VERSION`, now 8.2) it was reached under. Verdicts reached under older rules are not shown until they are rechecked.

See [technical.md](technical.md) to run it yourself.
