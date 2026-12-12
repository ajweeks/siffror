// Import a transcribed debate and check each politician's turns.
//   npx tsx scripts/debate.ts --file debatt.txt --title "SVT:s partiledardebatt" --date 2026-11-15
//        [--outlet SVT] [--url https://…] [--parties parties.json] [--no-check]
//   npx tsx scripts/debate.ts --debate deb_… [--turn 4]    check (again) an imported debate, or one turn
//   npx tsx scripts/debate.ts --debate deb_… --joint       only check contradicting statements together
// After every turn is checked, statements by two speakers that contradict each other are checked
// again together (lib/contradictions.ts); --no-joint skips that.
// The transcript format is in lib/transcript.ts ("[00:12:34] Namn (S): …", or WebVTT voice tags).
// --parties is a JSON object of name → party code, for transcripts that label speakers by name only.
// A machine transcript (scripts/transcribe-debate.sh) labels voices "Speaker 1"…: run without
// --speakers to list them, then give --speakers names.json ({ "Speaker 1": "Ulf Kristersson (M)",
// "Speaker 2": "Programledare", … }). Every voice must be named.
// Options: --extractor <model> --planner <model> --reviewer <model|none>
import fs from "node:fs";
import * as sdb from "../lib/db";
import { llmFromEnv } from "../lib/llm";
import type { Evidence } from "../lib/types";
import { findContradictions, candidates, counterpartOf } from "../lib/contradictions";
import { addLlmUsage, NO_LLM_USAGE, type LlmUsage } from "../lib/llm";
import type { Llm } from "litmus/lib/llm";
import { checkClaim, checkSpeech } from "../lib/pipeline";
import { DEFAULT_REVIEWER } from "../lib/review";
import { debateContext, debateTexts, isPoliticianTurn, nameVoices, newDebateId, parseTranscript, voices } from "../lib/transcript";
import { VERDICT_LABEL } from "../lib/types";
import { DEFAULT_EXTRACTOR, DEFAULT_PLANNER, printEvidence } from "./check";

function flag(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
}

async function main() {
  let debateId = flag("--debate");
  const file = flag("--file");
  if (!debateId && file) {
    const title = flag("--title");
    const date = flag("--date");
    if (!title || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      console.error("--title and --date (YYYY-MM-DD) are required with --file");
      process.exit(1);
    }
    const parties = flag("--parties") ? (JSON.parse(fs.readFileSync(flag("--parties")!, "utf8")) as Record<string, string>) : {};
    let raw = fs.readFileSync(file, "utf8");
    const numbered = voices(raw);
    if (numbered.length) {
      const names = flag("--speakers") ? (JSON.parse(fs.readFileSync(flag("--speakers")!, "utf8")) as Record<string, string>) : null;
      const named = names ? nameVoices(raw, names) : null;
      if (!named || named.unnamed.length) {
        console.error(named ? `Namnge också: ${named.unnamed.join(", ")}` : "Transkriptet har numrerade röster. Namnge dem i en JSON-fil och ge den med --speakers:");
        for (const v of numbered) console.error(`  "${v.label}": ${v.turns} inlägg, ${v.chars} tecken. ”${v.sample}…”`);
        process.exit(1);
      }
      raw = named.text;
    }
    const turns = parseTranscript(raw, parties);
    if (turns.length < 2) {
      console.error("Found fewer than two speaker turns. Each turn starts with 'Namn (Parti):'.");
      process.exit(1);
    }
    debateId = newDebateId();
    const texts = debateTexts(turns, { title, outlet: flag("--outlet") ?? "", date, url: flag("--url") ?? "" }, debateId, () => sdb.newId("txt"));
    for (const t of texts) sdb.saveText(t);
    console.log(`Debatt ${debateId}: ${texts.length} inlägg, ${texts.filter(isPoliticianTurn).length} att granska.`);
    for (const t of texts) console.log(`  ${String(t.source?.turn).padStart(3)} ${t.party.padEnd(3)} ${t.speaker} (${t.text.length} tecken)${isPoliticianTurn(t) ? "" : " – granskas inte"}`);
    if (process.argv.includes("--no-check")) return;
  }
  if (!debateId) {
    console.error("Give --file (with --title and --date) or --debate <id>.");
    process.exit(1);
  }
  const all = sdb.debateTurns(debateId);
  const only = flag("--turn");
  if (process.argv.includes("--joint")) {
    const cost = await jointCheck(debateId, llmFromEnv(), modelsFromFlags());
    console.log(`\nKlart: $${cost.toFixed(3)}. Öppna /debatt/${debateId}`);
    return;
  }
  const turns = all.filter((t) => (only ? String(t.source?.turn) === only : isPoliticianTurn(t)));
  const llm = llmFromEnv();
  const { reviewerModel, ...models } = modelsFromFlags();
  let total = 0;
  for (const t of turns) {
    console.log(`\n=== ${t.source?.turn}. ${t.speaker} (${t.party}) ===`);
    const run = sdb.createRun({ speechId: t.id, ...models });
    const result = await checkSpeech(t, {
      llm,
      ...models,
      reviewerModel,
      context: debateContext(t, all),
      emit: (e) => {
        if (e.type === "claim" && (e.evidence.stage === "done" || e.evidence.stage === "error")) sdb.saveEvidence(run.id, e.evidence);
      },
    });
    sdb.finishRun(run.id, result.usage, result.ms);
    total += result.usage.costUsd;
    for (const ev of result.evidence) printEvidence(ev);
    const counts: Record<string, number> = {};
    for (const ev of result.evidence) counts[ev.verdict ?? "ingen"] = (counts[ev.verdict ?? "ingen"] ?? 0) + 1;
    console.log(`  → ${Object.entries(counts).map(([v, n]) => `${n} ${VERDICT_LABEL[v as keyof typeof VERDICT_LABEL] ?? v}`).join(", ") || "inga uttalanden"}`);
  }
  if (!only && !process.argv.includes("--no-joint")) total += await jointCheck(debateId, llm, { ...models, reviewerModel });
  console.log(`\nKlart: ${turns.length} inlägg, $${total.toFixed(3)}. Öppna /debatt/${debateId}`);
}

function modelsFromFlags() {
  const reviewerFlag = flag("--reviewer");
  return {
    extractorModel: flag("--extractor") ?? DEFAULT_EXTRACTOR,
    plannerModel: flag("--planner") ?? DEFAULT_PLANNER,
    reviewerModel: reviewerFlag === "none" ? null : (reviewerFlag ?? DEFAULT_REVIEWER),
  };
}

/**
 * Check statements that contradict each other together. Each changed turn gets a new run holding
 * all its newest evidence, so the text view (newest run) and the record (newest per claim) agree.
 */
async function jointCheck(debateId: string, llm: Llm, models: { extractorModel: string; plannerModel: string; reviewerModel: string | null }): Promise<number> {
  const started = Date.now();
  const turns = sdb
    .debateTurns(debateId)
    .filter(isPoliticianTurn)
    .map((speech) => ({ speech, evidence: sdb.latestRun(speech.id)?.evidence ?? [] }));
  const found = await findContradictions(llm, models.extractorModel, candidates(turns));
  console.log(`\n=== Motsägelser: ${found.pairs.length} par ===`);
  const updated = new Map<string, Evidence>();
  const usage = new Map<string, LlmUsage>();
  for (const p of found.pairs) {
    console.log(`  ${p.a.speech.speaker} mot ${p.b.speech.speaker}: ${p.pointSv}`);
    for (const [x, y] of [[p.a, p.b], [p.b, p.a]] as const) {
      const ev = await checkClaim(x.ev.claim, x.speech, { llm, ...models, counterpart: counterpartOf(y, p.pointSv) });
      updated.set(ev.claim.claimId, ev);
      usage.set(x.speech.id, addLlmUsage(usage.get(x.speech.id) ?? NO_LLM_USAGE, ev.cost));
      const was = x.ev.verdict ? VERDICT_LABEL[x.ev.verdict] : "ingen";
      const now = ev.verdict ? VERDICT_LABEL[ev.verdict] : "ingen";
      console.log(`    ${x.speech.speaker}: ${was}${was === now ? "" : ` blir ${now}`}. ”${x.ev.claim.quote.slice(0, 90)}”`);
    }
  }
  let total = found.usage.costUsd;
  // A search that changes nothing has no run to carry its cost.
  if (!updated.size && found.usage.costUsd > 0) sdb.archiveSpend(`motsägelsesökning ${debateId}`, { costUsd: found.usage.costUsd, runs: 0, claims: 0, firstRunAt: started });
  let first = true;
  for (const t of turns) {
    if (!t.evidence.some((e) => updated.has(e.claim.claimId))) continue;
    const run = sdb.createRun({ speechId: t.speech.id, ...models });
    for (const e of t.evidence) sdb.saveEvidence(run.id, updated.get(e.claim.claimId) ?? e);
    // The pair search is charged to the first changed turn, so the spending total stays whole.
    const u = first ? addLlmUsage(usage.get(t.speech.id) ?? NO_LLM_USAGE, found.usage) : (usage.get(t.speech.id) ?? NO_LLM_USAGE);
    first = false;
    sdb.finishRun(run.id, u, Math.max(1, Date.now() - started));
    total += usage.get(t.speech.id)?.costUsd ?? 0;
  }
  return total;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
