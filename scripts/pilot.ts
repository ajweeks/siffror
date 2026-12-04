// The pre-sprint pilot: draw member speeches with a saved seed, extract their numerical claims,
// and (with --full) run the evidence chain on the eligible ones in the three starting topics.
//   npx tsx scripts/pilot.ts [--n 50] [--seed 20261105] [--full] [--extractor m] [--planner m]
// Writes data/pilot/{speeches,claims,evidence}-<seed>.jsonl and a labelling sheet CSV.
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../lib/paths";
import * as sdb from "../lib/db";
import { extractClaims } from "../lib/extract";
import { DEFAULT_REVIEWER } from "../lib/review";
import { addLlmUsage, llmFromEnv, NO_LLM_USAGE, type LlmUsage } from "../lib/llm";
import { formatSv } from "../lib/numbers";
import { checkClaim } from "../lib/pipeline";
import { isMemberSpeech, loadSpeeches, PARTIES, seededRandom, sampleSpeeches } from "../lib/riksdag";
import type { Claim, Evidence, Speech } from "../lib/types";
import { semaphore } from "litmus/lib/factcheck";

const PILOT_DIR = path.join(dataDir(), "pilot");
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
};
const STARTING_TOPICS = ["befolkning", "arbetsmarknad", "priser"];

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;

/** Like sampleSpeeches, but from the member speeches that pass `keep`. */
function sampleFiltered(n: number, seed: number, keep: (s: Speech) => boolean): Speech[] {
  const rnd = seededRandom(seed);
  const byParty = new Map<string, Speech[]>();
  for (const s of loadSpeeches("2025/26").filter(isMemberSpeech).filter(keep)) byParty.set(s.party, [...(byParty.get(s.party) ?? []), s]);
  for (const list of byParty.values())
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  const out: Speech[] = [];
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const p of PARTIES) {
      const s = byParty.get(p)?.[round];
      if (s && out.length < n) {
        out.push(s);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

async function main() {
  const n = Number(flag("--n") ?? 50);
  const seed = Number(flag("--seed") ?? 20261105);
  const full = process.argv.includes("--full");
  const extractorModel = flag("--extractor") ?? "claude-sonnet-5-5";
  const plannerModel = flag("--planner") ?? "claude-opus-5-5";
  // --reviewer none skips the second check on claims judged wrong.
  const reviewerFlag = flag("--reviewer");
  const reviewerModel = reviewerFlag === "none" ? null : (reviewerFlag ?? DEFAULT_REVIEWER);
  const llm = llmFromEnv();
  fs.mkdirSync(PILOT_DIR, { recursive: true });

  // --filter numeric: sample only speeches that mention at least two figures, equal per party.
  const filter = flag("--filter");
  const NUMERIC = /\d+(?:[,.]\d+)?\s*(procent|%|miljon|miljard|tusen|kronor|personer|procentenhet)|\b(var (tredje|fjärde|femte)|hälften|fördubbl|halver|tredubbl)/gi;
  const speeches = filter === "numeric" ? sampleFiltered(n, seed, (s) => (s.text.match(NUMERIC) ?? []).length >= 2) : sampleSpeeches(n, seed);
  console.log(filter ? `filter: ${filter}` : "filter: none (plain random member speeches)");
  fs.writeFileSync(path.join(PILOT_DIR, `speeches-${seed}.jsonl`), speeches.map((s) => JSON.stringify({ ...s, text: undefined, chars: s.text.length })).join("\n") + "\n");
  console.log(`seed ${seed}: ${speeches.length} speeches, per party`, Object.entries(speeches.reduce<Record<string, number>>((a, s) => ((a[s.party] = (a[s.party] ?? 0) + 1), a), {})));

  // 1. Extraction over every speech.
  const limit = semaphore(4);
  let usage = NO_LLM_USAGE;
  const claims: (Claim & { speech: Pick<Speech, "speaker" | "party" | "date" | "heading" | "url"> })[] = [];
  const claimsFile = path.join(PILOT_DIR, `claims-${seed}.jsonl`);
  const bySpeech = new Map<string, Claim[]>();
  // Per speech, so each stored run carries its own cost (the spending total sums runs).
  const extractionUsage = new Map<string, LlmUsage>();
  let done = 0;
  await Promise.all(
    speeches.map((s) =>
      limit(async () => {
        try {
          const res = await extractClaims(llm, s, { model: extractorModel });
          usage = addLlmUsage(usage, res.usage);
          extractionUsage.set(s.id, res.usage);
          bySpeech.set(s.id, res.claims);
          for (const c of res.claims) claims.push({ ...c, speech: { speaker: s.speaker, party: s.party, date: s.date, heading: s.heading, url: s.url } });
        } catch (err) {
          console.error(`extraction failed for ${s.id}:`, err instanceof Error ? err.message : err);
        }
        done++;
        if (done % 10 === 0) console.log(`extracted ${done}/${speeches.length}`);
      }),
    ),
  );
  fs.writeFileSync(claimsFile, claims.map((c) => JSON.stringify(c)).join("\n") + "\n");

  const count = <T,>(xs: T[], key: (x: T) => string) => xs.reduce<Record<string, number>>((a, x) => ((a[key(x)] = (a[key(x)] ?? 0) + 1), a), {});
  const eligible = claims.filter((c) => c.eligible);
  const inTopics = eligible.filter((c) => STARTING_TOPICS.includes(c.topic));
  console.log(`\n--- pilot counts (seed ${seed}) ---`);
  console.log(`claims: ${claims.length} in ${speeches.length} speeches (${(claims.length / speeches.length).toFixed(1)} per speech); speeches with ≥1 claim: ${[...bySpeech.values()].filter((l) => l.length).length}`);
  console.log(`eligible: ${eligible.length}; eligible in starting topics: ${inTopics.length} (speeches with ≥1: ${new Set(inTopics.map((c) => c.speechId)).size})`);
  console.log("by topic (all):", count(claims, (c) => c.topic));
  console.log("by topic (eligible):", count(eligible, (c) => c.topic));
  console.log("by type (eligible):", count(eligible, (c) => c.claimType));
  console.log("by party (eligible):", count(eligible, (c) => c.speech.party));
  console.log(`number parse failures: ${claims.filter((c) => !c.stated).length}`);
  console.log(`extraction cost $${usage.costUsd.toFixed(2)}`);

  // 2. Optionally, the evidence chain on eligible claims in the starting topics.
  const evidence: Evidence[] = [];
  if (full) {
    const byId = new Map(speeches.map((s) => [s.id, s]));
    const runs = new Map<string, string>();
    const runUsage = new Map<string, LlmUsage>();
    const started = Date.now();
    const limit2 = semaphore(3);
    let done2 = 0;
    await Promise.all(
      inTopics.map((c) =>
        limit2(async () => {
          const s = byId.get(c.speechId)!;
          if (!runs.has(s.id)) {
            runs.set(s.id, sdb.createRun({ speechId: s.id, extractorModel, plannerModel }).id);
            runUsage.set(s.id, extractionUsage.get(s.id) ?? NO_LLM_USAGE);
          }
          const { speech: _meta, ...claim } = c;
          const ev = await checkClaim(claim, s, { llm, extractorModel, plannerModel, reviewerModel });
          sdb.saveEvidence(runs.get(s.id)!, ev);
          usage = addLlmUsage(usage, ev.cost);
          runUsage.set(s.id, addLlmUsage(runUsage.get(s.id)!, ev.cost));
          evidence.push(ev);
          done2++;
          if (done2 % 10 === 0) console.log(`checked ${done2}/${inTopics.length}`);
        }),
      ),
    );
    // ms > 0 marks the run's usage as complete (see spendSummary in lib/db.ts).
    for (const [speechId, runId] of runs) sdb.finishRun(runId, runUsage.get(speechId)!, Math.max(1, Date.now() - started));
    fs.writeFileSync(path.join(PILOT_DIR, `evidence-${seed}.jsonl`), evidence.map((e) => JSON.stringify(e)).join("\n") + "\n");
    console.log(`\n--- evidence (${evidence.length} claims) ---`);
    console.log("verdicts:", count(evidence, (e) => e.verdict ?? e.stage));
    console.log(`table found (query ran): ${evidence.filter((e) => e.query).length}/${evidence.length}`);
    console.log("error types:", count(evidence.filter((e) => e.comparison?.errorType), (e) => e.comparison!.errorType!));
    console.log(`total cost $${usage.costUsd.toFixed(2)}`);
  }

  // 3. Labelling sheet.
  const evById = new Map(evidence.map((e) => [e.claim.claimId, e]));
  const header = ["claim_id", "speech_id", "date", "party", "speaker", "heading", "quote", "number_text", "stated", "quantity", "population", "period", "comparison_period", "claim_type", "topic", "eligible", "notes", "auto_verdict", "auto_error_type", "table_id", "scb_value", "auto_explanation", "label_verdict", "label_error_type", "label_rationale", "url"];
  const rows = claims.map((c) => {
    const e = evById.get(c.claimId);
    return [
      c.claimId, c.speechId, c.speech.date, c.speech.party, c.speech.speaker, c.speech.heading, c.quote, c.numberText,
      c.stated ? formatSv(c.stated.value, c.stated.unit, 2) : "", c.quantitySv, c.populationSv, c.periodSv, c.comparisonPeriodSv, c.claimType, c.topic,
      c.eligible ? "ja" : "nej", c.notesSv, e?.verdict ?? "", e?.comparison?.errorType ?? "", e?.query?.tableId ?? "",
      e?.computation ? formatSv(e.computation.result, e.computation.resultUnit, 2) : "", e?.comparison?.explanationSv ?? e?.reasonSv ?? "", "", "", "", c.speech.url,
    ].map(csvCell).join(",");
  });
  const sheet = path.join(PILOT_DIR, `labelling-${seed}.csv`);
  fs.writeFileSync(sheet, "﻿" + [header.join(","), ...rows].join("\n") + "\n");
  console.log(`\nlabelling sheet: ${sheet}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
