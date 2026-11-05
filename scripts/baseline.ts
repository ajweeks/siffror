// Run a baseline condition over the claims of a pilot file, for the checker comparison.
//   npx tsx scripts/baseline.ts --claims data/pilot/claims-20261106.jsonl --condition closed_book|web_search [--model claude-sonnet-5-5] [--topics befolkning,arbetsmarknad,priser] [--eligible]
// Writes data/pilot/baseline-<condition>-<model>-<seed>.jsonl in Evidence shape (for eval.ts --evidence).
import fs from "node:fs";
import path from "node:path";
import { semaphore } from "litmus/lib/factcheck";
import { CONDITIONS as BASELINES, type Condition as Baseline } from "../lib/baselines";
import { checkClaim } from "../lib/pipeline";
import { addLlmUsage, llmFromEnv, NO_LLM_USAGE } from "../lib/llm";
import { getSpeech } from "../lib/riksdag";
import type { Claim, Evidence, Speech } from "../lib/types";
import type { Llm } from "litmus/lib/llm";

type Condition = Baseline | "pipeline";
/** Every condition, including the structured pipeline itself (condition 5 in the brief), so one script produces comparable files. */
const CONDITIONS: Record<Condition, (llm: Llm, model: string, claim: Claim, speech: Speech) => Promise<Evidence>> = {
  ...BASELINES,
  pipeline: (llm, model, claim, speech) => checkClaim(claim, speech, { llm, extractorModel: claim.extractorModel, plannerModel: model }),
};

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
};

async function main() {
  const file = flag("--claims");
  const condition = flag("--condition") as Condition | null;
  const model = flag("--model") ?? "claude-sonnet-5-5";
  const topics = (flag("--topics") ?? "befolkning,arbetsmarknad,priser").split(",").filter(Boolean);
  if (!file || !condition || !(condition in CONDITIONS)) {
    console.error("Usage: baseline.ts --claims <jsonl> --condition closed_book|web_search|pipeline [--model m] [--topics a,b] [--eligible]");
    process.exit(1);
  }
  const claims = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Claim & { speech: Partial<Speech> })
    .filter((c) => (process.argv.includes("--eligible") ? c.eligible : true))
    .filter((c) => topics.includes(c.topic));
  const seed = path.basename(file).replace(/^claims-|\.jsonl$/g, "");
  const out = path.join(path.dirname(file), `baseline-${condition}-${model.replace(/[^\w.-]/g, "_")}-${seed}.jsonl`);
  const llm = llmFromEnv();
  const limit = semaphore(4);
  const results: Evidence[] = [];
  let usage = NO_LLM_USAGE;
  let done = 0;
  await Promise.all(
    claims.map((c) =>
      limit(async () => {
        const { speech: meta, ...claim } = c;
        const speech = getSpeech(claim.speechId) ?? ({ ...meta, id: claim.speechId, text: "" } as Speech);
        try {
          const ev = await CONDITIONS[condition](llm, model, claim, speech);
          results.push(ev);
          usage = addLlmUsage(usage, ev.cost);
        } catch (err) {
          console.error(`${claim.claimId} failed:`, err instanceof Error ? err.message : err);
        }
        if (++done % 10 === 0) console.log(`${done}/${claims.length}`);
      }),
    ),
  );
  fs.writeFileSync(out, results.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const counts = results.reduce<Record<string, number>>((a, e) => ((a[e.verdict ?? "fel"] = (a[e.verdict ?? "fel"] ?? 0) + 1), a), {});
  console.log(`${condition} (${model}): ${results.length} claims`, counts, `$${usage.costUsd.toFixed(2)} → ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
