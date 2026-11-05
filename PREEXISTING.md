# Pre-existing work (before the sprint on 13 November 2026)

Everything listed here was built on 5 November 2026, before the Apart AI x Epistemics sprint, and must be declared as pre-existing in the README and report.

## Code

- `siffror/lib/` — the whole pipeline: Riksdag ingest, Swedish number parsing, source registry and adapters (SCB, PxWeb v1, Eurostat), catalogue index, extraction and planning prompts, query validation, compute, compare, web fallback, baselines, metrics.
- `siffror/scripts/` — ingest, catalogue, check, pilot, baseline and eval CLIs.
- `siffror/app/`, `siffror/components/` — the viewer (speeches, claims, about/sources) and its API.
- `siffror/test/` — offline tests.
- In litmus: replaceable prompts (`PromptSet`), `verifyText()` and web-search domain restriction.

## Data

- `data/catalogue/` — SCB table list and value labels retrieved 5 November 2026.
- `data/pilot/` — two pilot samples (seeds 20261105 and 20261106) with extracted claims, automated evidence and labelling sheets. No human labels yet.
- `siffror/examples/motesanteckningar.md` — fictional meeting notes used as a demo input.

## Not yet done (sprint work)

Frozen prompts and tolerances, the development and test sets, human gold labels with a second labeller, the perturbed set, the checker comparison across two labs' models, Inspect tasks, the report and the final viewer.
