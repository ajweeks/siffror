# Project brief: Stämmer siffrorna?

Nov 5, 2026 · @AJ Weeks

## Summary

Build an open, auditable Swedish benchmark and pipeline that checks numerical claims in Riksdag speeches against SCB statistics.

**Research question:** what share of numerical claims in Riksdag speeches can be machine-checked against SCB data, how accurately, and which error types do checkers miss?

**Decision: this is one project with two phases, not two projects.** The Apart sprint delivers the evaluation: a Swedish gold set, a checker comparison and an error taxonomy. The continuation delivers the public database, human-verified findings and journalist outreach.

A separate idea 3 project would need its own labelled data, and this dataset is what makes it distinctive. Two projects would also compete with the 20 November workshop deadline for the Heron paper.

## Why this project

The project is built to answer a real epistemics question and to prove eval engineering skills to hiring managers.

| Audience | What they should see |
| --- | --- |
| Sprint judges | A direct answer to the sprint's "Do their numbers match?" example and its question about binding real content to checkable evidence |
| Apollo and model-evaluation tooling roles | A well-tested Python eval harness in Inspect, plus a results viewer built on AJ's visualization background |
| FAR.AI | Open-source research engineering, with experiments and a written result |
| P-Zero | Careful dataset work and a scrappy-to-robust research loop |
| Swedish journalists and fact-checkers | Evidence for every verdict, with links to the primary sources |

**What is new:** Swedish-language coverage, open code and data, deterministic arithmetic and a per-error-type evaluation of LLM checkers. [Full Fact](https://fullfact.org/about/) already runs large-scale monitoring, so scale is not the differentiator. Before the sprint, confirm that no equivalent Swedish project already exists.

## Scope

The sprint version covers explicit numerical claims from one parliamentary session, checked against SCB tables in a few topics.

**In scope**

- Speeches from the 2025/26 session, including replies, because exchanges often contain disputed figures
- Three starting topics: population and migration, labour market, prices and inflation
- Claims about a level, change, share, ranking or comparison
- Swedish prompts, claim text, labels, verdicts and viewer interface

**Out of scope for the sprint**

- Live monitoring, media articles, press releases and video
- Non-SCB sources, except marking a claim as `annan_källa`
- Causal claims, forecasts and policy opinions
- Public accusations or party rankings

**Language rule:** the pipeline runs entirely in Swedish, with no English translation step. SCB tables are queried with `lang=sv`. Use Canadian English for code identifiers, comments and developer documentation so international reviewers can assess the work. The Apart report is in English, with Swedish examples and English glosses, unless Apart says otherwise.

## Data sources

Both sources are public and machine-readable, but neither gives you claim-to-table matching for free.

| Source | Access | Key details | Traps |
| --- | --- | --- | --- |
| [Riksdag speeches](https://www.riksdagen.se/sv/dokument-och-lagar/riksdagens-oppna-data/anforanden/) | Bulk files per session, or the [query builder](https://data.riksdagen.se/anforandelista/) | Use the `csvt` file for 2025/26. Fields: `dok_id`, `dok_rm`, `dok_nummer`, `dok_datum`, `avsnittsrubrik`, `kammaraktivitet`, `anforande_nummer`, `talare`, `parti`, `anforandetext`, `intressent_id`, `rel_dok_id`, `replik` | Text cleaning needs testing. Ministers carry a title before their name. `anftyp=Nej` removes replies, so do not use that filter here. Attribute Sveriges riksdag as the source |
| [SCB PxWebApi v2](https://www.scb.se/vara-tjanster/oppna-data/pxwebapi/pxwebapi-v2/) | Base URL `https://statistikdatabasen.scb.se/api/v2`, tested live on 5 November 2026 | `GET /tables`, `/tables/{id}`, `/tables/{id}/metadata` and `/tables/{id}/data`. Limits: [150,000 cells per request and 30 calls per 10 seconds per IP](https://www.scb.se/api?menu=open) | Version 1 ends around the turn of 2026/27, so use v2 only. GET URLs are limited to about 2,100 characters, so use POST for long queries |

[PxWebApi v2 documentation](https://www.pxtools.net/PxWebApi/documentation/user-guide/) covers query syntax. Read each table's metadata before querying it: footnotes, `measuringType`, `priceType`, `adjustment` and reference periods can change a verdict.

**SCB search is not enough for retrieval.** A live search for `arbetslöshet` returned 252 tables, and the first two were about social benefit spending. Download the table catalogue and metadata into a local index, then search labels, variable names and subject paths.

**Current data may differ from what the speaker could see.** SCB serves current figures, and some may have been revised after the speech. A mismatch that could come from a revision must not be labelled as wrong.

## Architecture

The LLM reads Swedish and selects evidence, while deterministic code performs all calculations and comparisons.

### Pipeline stages

| Stage | Input | Output | LLM use |
| --- | --- | --- | --- |
| Ingest | Riksdag `csvt` file | Clean speeches with stable IDs | None |
| Extract | Speech text | Claims with quoted span and neighbouring context | Yes |
| Filter | Claims | Eligible claims with topic and claim type | Yes |
| Retrieve | Eligible claim | Ranked SCB tables from the local index | Optional reranking |
| Plan query | Claim and table metadata | Validated `StatQuery`, or `ej_kontrollerbar` | Yes |
| Fetch | `StatQuery` | Cached SCB response | None |
| Compute | SCB data and operation | Result with arithmetic trace | None |
| Compare | Stated and computed values | Verdict, error type and sensitivity check | None |
| Review | Evidence bundle | Viewer output and human decision | None |

Reject any `StatQuery` that names a table, variable or value absent from the stored metadata. Do not let the LLM repair invalid queries by writing arithmetic or free-form verdicts.

### Core records

```json
{
  "claim_id": "sha256:...",
  "source": {
    "dok_id": "...",
    "anforande_nummer": "...",
    "dok_datum": "2026-03-11",
    "talare": "...",
    "parti": "...",
    "quote": "...",
    "char_start": 412,
    "char_end": 487
  },
  "stated": {
    "value": 8.7,
    "unit": "procent",
    "quantity_sv": "arbetslöshet",
    "population_sv": "15-74 år",
    "period_sv": "februari 2026",
    "claim_type": "level"
  }
}
```

```json
{
  "claim_id": "sha256:...",
  "table_id": "TAB...",
  "selection": [
    {"variableCode": "Tid", "valueCodes": ["2026M02"]}
  ],
  "operation": "level",
  "metadata_notes": ["..."],
  "reasoning_sv": "..."
}
```

The `operation` field allows `level`, `absolute_change`, `percent_change`, `percentage_point_change`, `ratio`, `share` or `rank`. Example values above show structure only, not real statistics.

### Repository layout

```text
stammer-siffrorna/
  src/stammer/
    ingest/      Riksdag download and text normalization
    extract/     Claim extraction and eligibility filter
    scb/         API client, catalogue, cache and metadata
    query/       StatQuery schema, planner and validation
    compute/     Swedish parsing, arithmetic and verdict rules
    evidence/    Evidence bundles and viewer export
  evals/         Inspect tasks, solvers and scorers
  data/
    raw/         Ignored raw downloads
    gold/        Versioned labels and rationales
    perturbed/   Generated test cases
  viewer/        Swedish browser view of evidence bundles
  tests/         Unit, fixture and regression tests
  PREEXISTING.md Disclosure of work before 13 November
```

### Viewer

Show the quote in context, stated figure, SCB table link, selected values, arithmetic trace, verdict and checker disagreements. Add a simple sensitivity view for trend claims, showing how the conclusion changes across start dates. The viewer should make a reviewer faster, not make automated verdicts look final.

## Evaluation

The evaluation should measure how often a flagged error is really an error, because that determines whether the tool can safely inform public claims.

### Datasets

| Set | Size | Purpose |
| --- | --- | --- |
| Development set | 30 claims | Prompt and threshold tuning only |
| Random test set | About 100 claims | Coverage and real-world prevalence |
| Enriched test set | About 50 claims flagged by any checker | Enough likely errors to study failures; reported separately from the random set |
| Perturbed test set | About 200 variants | Recall by error type, using verified true claims with one controlled error injected |

Freeze prompts, tolerances and code before opening the test sets. Sample the same number of speeches per party where possible, and record the sampling code and random seed.

### Verdicts

| Verdict | Meaning |
| --- | --- |
| `stämmer` | Matches at the precision the speaker stated |
| `stämmer_ungefär` | Close, but outside rounding tolerance |
| `stämmer_inte` | Conflicts with the correct statistic under the claim's most reasonable reading |
| `vilseledande` | The figure matches, but the framing or baseline gives a misleading impression |
| `ej_kontrollerbar` | Too vague or missing a defined quantity, period or population |
| `annan_källa` | Plausibly relies on a non-SCB source |

Propose the numeric tolerance from the development set, then freeze it. A verdict of `vilseledande` always needs human review.

### Error taxonomy

| Label | Example |
| --- | --- |
| `fel_värde` | The stated figure is wrong |
| `fel_period` | The figure belongs to another time period |
| `fel_nämnare` | The percentage uses the wrong base |
| `fel_population` | The figure applies to another group or region |
| `procent_procentenhet` | Percent is confused with percentage points |
| `nominellt_reellt` | Current and fixed prices are mixed |
| `fel_definition` | Different definitions are mixed, such as survey and registered unemployment |
| `vald_baslinje` | The chosen start date reverses or inflates the trend |
| `annan` | The error does not fit the taxonomy; treat frequent cases as a taxonomy gap |

### Checkers to compare

1. **Closed-book LLM:** the model judges the claim without tools.
2. **Web-search LLM:** the model can search the web.
3. **Existing app:** the prototype runs as a baseline if it handles Swedish input.
4. **SCB-tool agent:** the model can freely search and query SCB, then decides the verdict.
5. **Structured pipeline:** the model selects evidence, and code computes the verdict.

Run conditions 1, 2, 4 and 5 on at least two models from different labs. The main hypothesis is that condition 5 has the highest precision on `stämmer_inte`, possibly with lower coverage.

### Metrics

- **Primary:** precision and recall for `stämmer_inte`, with bootstrap 95% confidence intervals
- **Coverage:** share of eligible claims that receive a checkable verdict, plus the precision-coverage curve
- **Failure analysis:** a confusion matrix by verdict, and recall by error type
- **Pipeline stages:** claim extraction precision and recall, correct table in the top k, query accuracy
- **Reliability:** Cohen's kappa between two independent labellers on at least 40 claims
- **Operations:** cost and runtime per claim

Report results from the random, enriched and perturbed sets separately. Do not estimate real-world error rates from the enriched or perturbed sets.

## Plan

Keep preparation light until the Heron paper is submitted, and make the go or no-go decision before the sprint starts.

&#91;embedded content: project roadmap · 4 phases, 1 gate\]

### Sprint boundary

Code and labels created before 13 November must be listed as pre-existing in the README and report. New sprint work should be the frozen evaluation, full gold labels, checker comparison, perturbation study, analysis, report and final viewer. Submissions close on 15 November at 23:59 AoE, which is 12:59 on 16 November in Stockholm.

### Pre-sprint go or no-go

Proceed only if a pilot of 50 sampled speeches shows all of the following:

- Enough explicit numerical claims in the three topics to reach the planned test size
- A correct SCB table can be found for most eligible pilot claims
- The verdict schema can represent the pilot claims without frequent special cases

If the pilot fails, widen the topics first. If that also fails, switch to a narrower cross-check of LLM fact-checkers on existing labelled Swedish or English data.

### Acceptance criteria

- [ ] One command downloads and normalizes the 2025/26 speeches
- [ ] Local SCB catalogue and cached raw responses are versioned by retrieval time
- [ ] Every verdict links to its speech, table, query, calculation and retrieval time
- [ ] Code performs all arithmetic and comparisons, with unit tests on Swedish number formats
- [ ] All checker conditions run as Inspect tasks and produce reproducible logs
- [ ] Gold labels include rationale, evidence link and second-labeller results
- [ ] Report is 8 pages or fewer, excluding references and appendices, with a 150 to 250 word abstract
- [ ] Report includes the required Limitations and Dual-Use / Ethical Considerations appendix
- [ ] Pre-existing code and labels are identified in the README and report
- [ ] Tests and lint run in CI, and a clean checkout reproduces the main tables from cached data

## Risks and safeguards

The largest risk is a wrong public accusation, so automated output stays internal until a person has verified it.

| Risk | Safeguard |
| --- | --- |
| A false claim of error harms a named speaker and the project | Publish no named finding without human review, the original context and a request for the speaker's source |
| Revised data creates false errors | Treat possible revisions as unresolved unless a dated source confirms the earlier figure |
| Sampling makes one party look worse | Use equal per-party sampling where possible, report uncertainty and avoid party rankings in the sprint |
| Too few real errors for meaningful recall | Use the enriched and perturbed sets, and report them separately |
| One labeller's judgment shapes the results | Recruit a second labeller and publish disagreements |
| LLM checker and labels share the same bias | Label from primary evidence before seeing checker verdicts on the test sets |
| The tool is used for selective political attacks | Publish the method, denominators, correct claims and known limits, not only failures |
| Personal and political data rules apply | Keep only necessary data about public speech, and get advice before publishing a named database |
| The Heron paper suffers | Treat 20 November as the priority, and cut the viewer before cutting evaluation quality |

## Open decisions and first tasks

The builder can start now, but AJ should decide the budget, models and second labeller before the sprint.

### Decisions for AJ

- [ ] Which models and API budget should the evaluation use?
- [ ] Is `Stämmer siffrorna?` the project name?
- [ ] Who will be the second labeller?
- [ ] Should the fact-checking app be opened enough to act as a reproducible baseline?
- [ ] Which code and data licences should the public repository use, after checking SCB's reuse terms?
- [ ] Does Apart accept an English report with Swedish source material? This brief assumes yes.

### First tasks for the building agent

1. Scaffold the Python repository with `uv`, `ruff`, type checking, `pytest` and GitHub Actions.
2. Download the 2025/26 `csvt` file, inspect its encoding and cleaned text, and write a normalizer.
3. Build the SCB client with caching, rate limiting, POST support and metadata parsing.
4. Index the three starting topics from `/tables` and each table's metadata.
5. Implement Swedish number and quantity parsing, covering decimal commas, spaced thousands, `miljoner`, `miljarder`, `var tredje` and `procentenheter`.
6. Draw 50 speeches using a saved random seed and produce a pilot claim file for AJ to label.
7. Report pilot counts against the go or no-go criteria before building the checker comparison.

## Sources

- [Apart Research: AI x Epistemics Research Sprint](https://apartresearch.com/sprints/ai-x-epistemics-research-sprint-2026-11-13-to-2026-11-15)
- [Sveriges riksdag: Anföranden](https://www.riksdagen.se/sv/dokument-och-lagar/riksdagens-oppna-data/anforanden/)
- [SCB: Statistikdatabasens API](https://www.scb.se/api?menu=open)
- [SCB: PxWebApi v2](https://www.scb.se/vara-tjanster/oppna-data/pxwebapi/pxwebapi-v2/)
- [PxWebApi 2 user guide](https://www.pxtools.net/PxWebApi/documentation/user-guide/)
- [Inspect](https://github.com/UKGovernmentBEIS/inspect_ai)
