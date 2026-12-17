// List speeches whose newest run holds stale verdicts (older than the minimum version in
// lib/version.ts), and with --run check them again with the current rules.
//   npm run recheck                   # list, with the cost of the stale runs as a guide
//   npm run recheck -- --min 2        # treat everything below version 2 as stale
//   ANTHROPIC_API_KEY=… npm run recheck -- --run [--limit 5]
//   ANTHROPIC_API_KEY=… npm run recheck -- --claim <claim id>   # one claim, the text's others kept

import * as sdb from "../lib/db";
import { DEFAULT_MODELS } from "../lib/api";
import { llmFromEnv } from "../lib/llm";
import { checkClaim, checkSpeech } from "../lib/pipeline";
import { getSpeech } from "../lib/riksdag";
import { isStale, minValidVersion, PIPELINE_VERSION } from "../lib/version";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
};

const usd = (n: number) => "$" + n.toFixed(3);

/**
 * Check one claim again with the current rules, keeping its extracted wording. The result is saved
 * as a new run of its text that carries the text's other claims over unchanged, since a page shows
 * a text's newest run. The run's cost is the one claim's.
 */
async function recheckClaim(claimId: string) {
  const old = sdb.latestEvidenceFor(claimId);
  if (!old) throw new Error(`Inget påstående med id ${claimId}.`);
  const speechId = old.claim.speechId;
  const speech = speechId.startsWith("txt_") ? sdb.getText(speechId) : getSpeech(speechId);
  if (!speech) throw new Error(`Texten ${speechId} finns inte längre.`);
  const latest = sdb.latestRun(speechId);
  const started = Date.now();
  const ev = await checkClaim(old.claim, speech, { llm: llmFromEnv(), ...DEFAULT_MODELS });
  const run = sdb.createRun({ speechId, extractorModel: DEFAULT_MODELS.extractorModel, plannerModel: DEFAULT_MODELS.plannerModel });
  for (const e of latest?.evidence ?? []) if (e.claim.claimId !== claimId) sdb.saveEvidence(run.id, e);
  sdb.saveEvidence(run.id, ev);
  sdb.finishRun(run.id, ev.cost ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 }, Date.now() - started);
  console.log(`${speechId} ${claimId}: ${old.verdict ?? old.stage} (version ${old.version ?? 1}) blev ${ev.verdict ?? ev.stage} (version ${ev.version}), ${usd(ev.cost?.costUsd ?? 0)}`);
  console.log(`  "${ev.claim.quote}": ${ev.comparison?.explanationSv ?? ev.reasonSv ?? ev.error ?? ""}`);
  if (ev.review) console.log(`  Andra granskningen: ${ev.review.outcome} (var ${ev.review.originalVerdict}). ${ev.review.reasonSv}`);
}

async function main() {
  const claimId = flag("--claim");
  if (claimId) return recheckClaim(claimId);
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
