// Evaluation metrics for the checker comparison: precision and recall on `stämmer_inte` with
// bootstrap confidence intervals, a confusion matrix over verdicts, coverage, recall by error
// type, and Cohen's kappa between two labellers. Pure functions over (predicted, gold) pairs.

import type { ErrorType, Verdict } from "./types";
import { VERDICTS } from "./types";

export interface Pair {
  claimId: string;
  predicted: Verdict | null;
  gold: Verdict;
  goldErrorType?: ErrorType | null;
  predictedErrorType?: ErrorType | null;
}

export interface PrecisionRecall {
  precision: number | null;
  recall: number | null;
  f1: number | null;
  tp: number;
  fp: number;
  fn: number;
  ci: { precision: [number, number] | null; recall: [number, number] | null };
}

/** Deterministic PRNG so bootstrap results are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prOf = (pairs: Pair[], target: Verdict) => {
  let tp = 0,
    fp = 0,
    fn = 0;
  for (const p of pairs) {
    const pred = p.predicted === target;
    const gold = p.gold === target;
    if (pred && gold) tp++;
    else if (pred) fp++;
    else if (gold) fn++;
  }
  return { tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
};

function percentile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))));
  return s[i];
}

/** Precision and recall for one verdict (default `stämmer_inte`), with 95 % bootstrap intervals. */
export function precisionRecall(pairs: Pair[], target: Verdict = "stämmer_inte", opts: { samples?: number; seed?: number } = {}): PrecisionRecall {
  const base = prOf(pairs, target);
  const f1 = base.precision !== null && base.recall !== null && base.precision + base.recall > 0 ? (2 * base.precision * base.recall) / (base.precision + base.recall) : null;
  const samples = opts.samples ?? 1000;
  const rand = rng(opts.seed ?? 1);
  const ps: number[] = [];
  const rs: number[] = [];
  if (pairs.length) {
    for (let s = 0; s < samples; s++) {
      const draw: Pair[] = [];
      for (let i = 0; i < pairs.length; i++) draw.push(pairs[Math.floor(rand() * pairs.length)]);
      const r = prOf(draw, target);
      if (r.precision !== null) ps.push(r.precision);
      if (r.recall !== null) rs.push(r.recall);
    }
  }
  return {
    ...base,
    f1,
    ci: {
      precision: ps.length ? [percentile(ps, 0.025), percentile(ps, 0.975)] : null,
      recall: rs.length ? [percentile(rs, 0.025), percentile(rs, 0.975)] : null,
    },
  };
}

/** Rows are gold verdicts, columns predicted (plus "ingen" for no verdict). */
export function confusionMatrix(pairs: Pair[]): { labels: string[]; rows: Record<string, Record<string, number>> } {
  const labels = [...VERDICTS, "ingen"];
  const rows: Record<string, Record<string, number>> = {};
  for (const g of VERDICTS) rows[g] = Object.fromEntries(labels.map((l) => [l, 0]));
  for (const p of pairs) rows[p.gold][p.predicted ?? "ingen"]++;
  return { labels, rows };
}

/** Share of claims that got a checkable verdict (anything but `ej_kontrollerbar`, `annan_källa` or none). */
export function coverage(pairs: Pair[]): number | null {
  if (!pairs.length) return null;
  const covered = pairs.filter((p) => p.predicted && p.predicted !== "ej_kontrollerbar" && p.predicted !== "annan_källa").length;
  return covered / pairs.length;
}

/** Among gold `stämmer_inte` claims of each error type, how many the checker caught (any problem verdict). */
export function recallByErrorType(pairs: Pair[]): Record<string, { caught: number; total: number }> {
  const out: Record<string, { caught: number; total: number }> = {};
  for (const p of pairs) {
    if (p.gold !== "stämmer_inte" || !p.goldErrorType) continue;
    const t = (out[p.goldErrorType] ??= { caught: 0, total: 0 });
    t.total++;
    if (p.predicted === "stämmer_inte") t.caught++;
  }
  return out;
}

/** Cohen's kappa for two labellers' verdicts over the same claims. */
export function cohensKappa(a: string[], b: string[]): number | null {
  if (a.length !== b.length || !a.length) return null;
  const labels = [...new Set([...a, ...b])];
  const n = a.length;
  let agree = 0;
  const ca: Record<string, number> = {};
  const cb: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) agree++;
    ca[a[i]] = (ca[a[i]] ?? 0) + 1;
    cb[b[i]] = (cb[b[i]] ?? 0) + 1;
  }
  const po = agree / n;
  const pe = labels.reduce((s, l) => s + ((ca[l] ?? 0) / n) * ((cb[l] ?? 0) / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}
