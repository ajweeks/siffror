// Score a run against human labels.
//   npx tsx scripts/eval.ts [--labeller name] [--gold data/gold/labels.jsonl] [--evidence file.jsonl]
//   npx tsx scripts/eval.ts --compare a.jsonl,b.jsonl,c.jsonl     (no labels: distributions and agreement)
// Labels come from the database (the viewer's "Mänsklig bedömning") unless --gold names a JSONL of
// {claimId, verdict, errorType?}. Predictions come from the newest evidence per claim in the
// database, or from an evidence JSONL (--evidence).
import fs from "node:fs";
import path from "node:path";
import * as sdb from "../lib/db";
import { cohensKappa, confusionMatrix, coverage, precisionRecall, recallByErrorType, type Pair } from "../lib/metrics";
import type { ErrorType, Evidence, Verdict } from "../lib/types";
import { VERDICTS } from "../lib/types";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
};

/** Without labels: how the conditions' verdicts are distributed and how often they agree. */
function compareConditions(files: string[]) {
  const sets = files.map((f) => ({
    name: path.basename(f).replace(/^baseline-|\.jsonl$/g, ""),
    byId: new Map(
      fs
        .readFileSync(f, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Evidence)
        .map((e) => [e.claim.claimId, e]),
    ),
  }));
  const ids = [...new Set(sets.flatMap((s) => [...s.byId.keys()]))];
  console.log(`${ids.length} claims across ${sets.length} conditions\n`);
  console.log("verdict".padEnd(18) + sets.map((s) => s.name.slice(0, 22).padStart(24)).join(""));
  for (const v of [...VERDICTS, "ingen"]) {
    const row = sets.map((s) => ids.filter((id) => (s.byId.get(id)?.verdict ?? "ingen") === v).length);
    console.log(v.padEnd(18) + row.map((n) => String(n).padStart(24)).join(""));
  }
  console.log("\ncost $".padEnd(18) + sets.map((s) => [...s.byId.values()].reduce((a, e) => a + e.cost.costUsd, 0).toFixed(2).padStart(24)).join(""));
  console.log("median s".padEnd(18) + sets.map((s) => {
    const ms = [...s.byId.values()].map((e) => e.ms).sort((a, b) => a - b);
    return (ms.length ? ms[Math.floor(ms.length / 2)] / 1000 : 0).toFixed(1).padStart(24);
  }).join(""));
  console.log("\npairwise agreement on verdict (same label), and on 'problem or not' (stämmer_inte vs rest):");
  for (let i = 0; i < sets.length; i++)
    for (let j = i + 1; j < sets.length; j++) {
      const both = ids.filter((id) => sets[i].byId.has(id) && sets[j].byId.has(id));
      const same = both.filter((id) => sets[i].byId.get(id)!.verdict === sets[j].byId.get(id)!.verdict).length;
      const sameProblem = both.filter((id) => (sets[i].byId.get(id)!.verdict === "stämmer_inte") === (sets[j].byId.get(id)!.verdict === "stämmer_inte")).length;
      console.log(`  ${sets[i].name} vs ${sets[j].name}: ${same}/${both.length} same verdict, ${sameProblem}/${both.length} same problem flag`);
    }
  console.log("\nclaims where conditions disagree on 'stämmer_inte':");
  for (const id of ids) {
    const vs = sets.map((s) => s.byId.get(id)?.verdict ?? "ingen");
    if (new Set(vs.map((v) => v === "stämmer_inte")).size > 1) {
      const any = sets.find((s) => s.byId.has(id))!.byId.get(id)!;
      console.log(`  ${any.claim.numberText.slice(0, 30).padEnd(30)} ${any.claim.quantitySv.slice(0, 36).padEnd(36)} ${vs.map((v) => v.padEnd(16)).join(" ")}`);
    }
  }
}

async function main() {
  const compare = flag("--compare");
  if (compare) return compareConditions(compare.split(",").map((f) => f.trim()).filter(Boolean));
  const goldFile = flag("--gold");
  const evidenceFile = flag("--evidence");
  const labeller = flag("--labeller");

  let gold: { claimId: string; verdict: Verdict; errorType?: ErrorType | null; labeller?: string }[];
  if (goldFile) {
    gold = fs
      .readFileSync(goldFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } else {
    gold = sdb.allLabels().map((l) => ({ claimId: l.claimId, verdict: l.verdict as Verdict, errorType: l.errorType as ErrorType | null, labeller: l.labeller }));
  }
  const labellers = [...new Set(gold.map((g) => g.labeller).filter(Boolean))];
  const primary = labeller ?? labellers[0];
  const mine = gold.filter((g) => !g.labeller || g.labeller === primary);
  if (!mine.length) {
    console.log("No labels yet. Label claims in the viewer (/siffror) or pass --gold.");
    return;
  }

  let evidenceById: Map<string, Evidence>;
  if (evidenceFile) {
    evidenceById = new Map(
      fs
        .readFileSync(evidenceFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Evidence)
        .map((e) => [e.claim.claimId, e]),
    );
  } else {
    evidenceById = new Map(mine.map((g) => [g.claimId, sdb.latestEvidenceFor(g.claimId)]).filter((x): x is [string, Evidence] => !!x[1]));
  }

  const pairs: Pair[] = mine.map((g) => {
    const e = evidenceById.get(g.claimId);
    return { claimId: g.claimId, gold: g.verdict, goldErrorType: g.errorType ?? null, predicted: e?.verdict ?? null, predictedErrorType: e?.comparison?.errorType ?? null };
  });

  const pr = precisionRecall(pairs);
  const fmt = (x: number | null) => (x === null ? "–" : (x * 100).toFixed(0) + " %");
  const ci = (c: [number, number] | null) => (c ? ` [${fmt(c[0])}–${fmt(c[1])}]` : "");
  console.log(`labels: ${mine.length} by ${primary ?? "okänd"}; predictions found for ${pairs.filter((p) => p.predicted).length}`);
  console.log(`stämmer_inte: precision ${fmt(pr.precision)}${ci(pr.ci.precision)}, recall ${fmt(pr.recall)}${ci(pr.ci.recall)}, F1 ${fmt(pr.f1)} (tp ${pr.tp}, fp ${pr.fp}, fn ${pr.fn})`);
  console.log(`coverage: ${fmt(coverage(pairs))}`);
  const cm = confusionMatrix(pairs);
  console.log("\nconfusion (rows gold, columns predicted):");
  console.log("".padEnd(18) + cm.labels.map((l) => l.slice(0, 9).padStart(10)).join(""));
  for (const [g, row] of Object.entries(cm.rows)) console.log(g.padEnd(18) + cm.labels.map((l) => String(row[l]).padStart(10)).join(""));
  const byType = recallByErrorType(pairs);
  if (Object.keys(byType).length) {
    console.log("\nrecall by error type:");
    for (const [t, r] of Object.entries(byType)) console.log(`  ${t.padEnd(22)} ${r.caught}/${r.total}`);
  }
  if (labellers.length >= 2) {
    const [a, b] = labellers;
    const byA = new Map(gold.filter((g) => g.labeller === a).map((g) => [g.claimId, g.verdict]));
    const both = gold.filter((g) => g.labeller === b && byA.has(g.claimId));
    const k = cohensKappa(
      both.map((g) => byA.get(g.claimId)!),
      both.map((g) => g.verdict),
    );
    console.log(`\nagreement ${a} vs ${b} on ${both.length} claims: kappa ${k === null ? "–" : k.toFixed(2)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
