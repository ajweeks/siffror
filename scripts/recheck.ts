// List speeches whose newest run holds stale verdicts (older than the minimum version in
// lib/version.ts), and with --run check them again with the current rules.
//   npm run recheck                   # list, with the cost of the stale runs as a guide
//   npm run recheck -- --min 2        # treat everything below version 2 as stale
//   ANTHROPIC_API_KEY=… npm run recheck -- --run [--limit 5]

import * as sdb from "../lib/db";
import { DEFAULT_MODELS } from "../lib/api";
import { llmFromEnv } from "../lib/llm";
import { checkSpeech } from "../lib/pipeline";
import { getSpeech } from "../lib/riksdag";
import { isStale, minValidVersion, PIPELINE_VERSION } from "../lib/version";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
};

const usd = (n: number) => "$" + n.toFixed(3);

async function main() {
  const min = Number(flag("--min")) || minValidVersion();
  const limit = Number(flag("--limit")) || Infinity;
  const run = process.argv.includes("--run");
  const stale: { speechId: string; claims: number; staleClaims: number; costUsd: number }[] = [];
  for (const speechId of sdb.checkedSummary().keys()) {
    const latest = sdb.latestRun(speechId);
    if (!latest) continue;
    const n = latest.evidence.filter((e) => isStale(e, min)).length;
    if (n) stale.push({ speechId, claims: latest.evidence.length, staleClaims: n, costUsd: latest.run.usage.costUsd });
  }
  console.log(`Regler: version ${PIPELINE_VERSION}; lägsta giltiga huvudversion ${min}. ${stale.length} anföranden har inaktuella bedömningar.`);
  for (const s of stale) console.log(`  ${s.speechId.padEnd(14)} ${s.staleClaims}/${s.claims} inaktuella  (förra körningen ${usd(s.costUsd)})`);
  if (!run) {
    const total = stale.reduce((a, s) => a + s.costUsd, 0);
    if (stale.length) console.log(`\nKör igen med --run. Förra körningarna kostade sammanlagt ${usd(total)}; nya regler (granskning, Opus som planerare) kostar mer.`);
    return;
  }
  const llm = llmFromEnv();
  for (const s of stale.slice(0, limit)) {
    const speech = s.speechId.startsWith("txt_") ? sdb.getText(s.speechId) : getSpeech(s.speechId);
    if (!speech) {
      console.log(`  ${s.speechId}: finns inte längre, hoppar över`);
      continue;
    }
    const r = sdb.createRun({ speechId: speech.id, extractorModel: DEFAULT_MODELS.extractorModel, plannerModel: DEFAULT_MODELS.plannerModel });
    const result = await checkSpeech(speech, {
      llm,
      ...DEFAULT_MODELS,
      emit: (e) => {
        if (e.type === "claim" && (e.evidence.stage === "done" || e.evidence.stage === "error")) sdb.saveEvidence(r.id, e.evidence);
      },
    });
    sdb.finishRun(r.id, result.usage, result.ms);
    console.log(`  ${speech.id}: ${result.evidence.length} påståenden, ${usd(result.usage.costUsd)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
