// Stages 3 and 4: find candidate SCB tables for a claim and have the model turn one of them into a
// StatQuery. Every code the model names is checked against the table's metadata before use.

import { z } from "zod";
import type { Llm } from "litmus/lib/llm";
import { getTable, isLocal, metadataFor, searchTables, tokenize } from "./catalogue";
import { sourceShort } from "./stats";
import { addLlmUsage, NO_LLM_USAGE, structured, type LlmUsage } from "./llm";
import { PLAN_SYSTEM, planUser } from "./prompts";
import { codesOf, labelOf } from "./jsonstat";
import { latestPeriodBefore, periodEnd } from "./periods";
import type { JsonStat } from "./stats";
import type { CandidateTable, Claim, Operation, Selection, Speech, StatQuery } from "./types";
import { CLAIM_TYPES } from "./types";

const OPERATIONS = CLAIM_TYPES as [Operation, ...Operation[]];
const SelectionSchema = z.object({ variableCode: z.string(), valueCodes: z.array(z.string()) });

export const PlanSchema = z.object({
  decision: z.enum(["query", "ej_kontrollerbar", "annan_källa"]),
  table_id: z.string(),
  operation: z.enum(OPERATIONS),
  selection: z.array(SelectionSchema),
  /** Empty unless the operation is share or ratio. */
  denominator: z.array(SelectionSchema),
  rank_over: z.string(),
  rank_target: z.string(),
  /** 100 − the percentage, for claims about the share that does NOT have a property the table counts. */
  complement: z.boolean(),
  expected_unit: z.string(),
  metadata_notes_sv: z.array(z.string()),
  reasoning_sv: z.string(),
  retry_search_terms_sv: z.array(z.string()),
});
export type Plan = z.infer<typeof PlanSchema>;

const MONTHS = /januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december/i;

/** The granularity and year a claim's period implies, for ranking tables. */
export function periodHints(claim: Claim, speechDate: string): { timeUnit?: string; year?: number; fromYear?: number } {
  const p = `${claim.periodSv} ${claim.comparisonPeriodSv}`;
  const yearM = claim.periodSv.match(/(19|20)\d\d/);
  const year = yearM ? Number(yearM[0]) : Number(speechDate.slice(0, 4));
  const fromM = claim.comparisonPeriodSv.match(/(19|20)\d\d/);
  const from = fromM ? { fromYear: Number(fromM[0]) } : {};
  return { ...hintsFor(p, claim, year), ...from };
}

function hintsFor(p: string, claim: Claim, year: number): { timeUnit?: string; year?: number } {
  if (/\d{4}M\d{2}/.test(p) || MONTHS.test(p) || /månad/i.test(p)) return { timeUnit: "Monthly", year };
  if (/\d{4}K[1-4]/.test(p) || /kvartal/i.test(p)) return { timeUnit: "Quarterly", year };
  if (/^\s*(19|20)\d\d\s*$/.test(claim.periodSv)) return { timeUnit: "Annual", year };
  return { year };
}

/** Candidate tables for a claim, from its search terms and wording. */
export function retrieve(claim: Claim, speechDate: string, extraTerms: string[] = [], limit = 10, sources?: string[]): CandidateTable[] {
  const query = [...claim.searchTermsSv, ...extraTerms, claim.quantitySv, claim.populationSv].join(" ");
  return searchTables(query, { ...periodHints(claim, speechDate), limit, sources, local: isLocal(claim.populationSv) });
}

/** Metadata for a table as a compact text block the planner can read. Large value lists are trimmed to what matches the claim. */
export function compactMetadata(id: string, ds: JsonStat, claim: Claim, speechDate: string): string {
  const t = getTable(id);
  const src = t ? sourceShort(t.id) : "";
  const terms = new Set(tokenize([...claim.searchTermsSv, claim.quantitySv, claim.populationSv, claim.periodSv, claim.comparisonPeriodSv].join(" "), true));
  const lines = [`[${t?.id ?? id}] ${ds.label}${t ? ` (${src}; ${t.timeUnit}${t.firstPeriod ? `, ${t.firstPeriod}–${t.lastPeriod}` : ""}${t.updated ? `, uppdaterad ${t.updated.slice(0, 10)}` : ""})` : ""}`, "Variabler:"];
  const timeDim = ds.role?.time?.[0] ?? "Tid";
  for (const [code, dim] of Object.entries(ds.dimension)) {
    const codes = codesOf(ds, code);
    const elim = dim.extension?.elimination ? " [kan utelämnas]" : "";
    const unit = dim.category.unit ? ` [enhet: ${[...new Set(Object.values(dim.category.unit).map((u) => u.base))].join("/")}]` : "";
    if (code === timeDim) {
      const latest = latestPeriodBefore(codes, speechDate);
      lines.push(
        `- ${code} (${dim.label}): ${codes[0]} … ${codes[codes.length - 1]} (${codes.length} värden, format som ${codes[codes.length - 1]}). Senaste period som avslutats före anförandet ${speechDate}: ${latest ?? "ingen"}. Perioder efter anförandet får inte väljas.`,
      );
      continue;
    }
    const show = (c: string) => `${c}=${labelOf(ds, code, c)}`;
    if (codes.length <= 40) {
      lines.push(`- ${code} (${dim.label})${elim}${unit}: ${codes.map(show).join("; ")}`);
    } else {
      const matching = codes.filter((c) => tokenize(labelOf(ds, code, c)).some((tok) => terms.has(tok)));
      // Totals are what a claim about the whole country or population needs; never trim them away.
      const totals = codes.filter((c) => /total|samtliga|hela riket|^riket$|^alla\b|^00$|^tot/i.test(`${labelOf(ds, code, c)} ${c}`));
      const picked = [...new Set([...totals.slice(0, 6), ...codes.slice(0, 5), ...matching.slice(0, 30)])];
      lines.push(`- ${code} (${dim.label})${elim}${unit}: ${picked.map(show).join("; ")} … (${codes.length} värden totalt; ${matching.length} matchar påståendet)`);
    }
    const pt = dim.extension?.priceType;
    if (pt && Object.values(pt).some((v) => v && v !== "NotApplicable")) lines.push(`  prisbas: ${Object.entries(pt).map(([c, v]) => `${c}=${v}`).join("; ")}`);
  }
  const notes = (ds.note ?? []).map((n) => n.replace(/\s+/g, " ").slice(0, 240));
  if (notes.length) lines.push(`Noter: ${notes.slice(0, 4).join(" | ")}`);
  return lines.join("\n");
}

/** Problems with a plan against the table's metadata; empty when it can be run. */
export function validatePlan(plan: Plan, ds: JsonStat, speechDate?: string): string[] {
  const errors: string[] = [];
  const timeDim = ds.role?.time?.[0] ?? "Tid";
  const dims = Object.keys(ds.dimension);
  const check = (sel: Selection[], what: string) => {
    const seen = new Set<string>();
    for (const s of sel) {
      if (!dims.includes(s.variableCode)) {
        errors.push(`${what}: variabeln "${s.variableCode}" finns inte i tabellen (finns: ${dims.join(", ")}).`);
        continue;
      }
      if (seen.has(s.variableCode)) errors.push(`${what}: variabeln "${s.variableCode}" anges två gånger.`);
      seen.add(s.variableCode);
      const codes = codesOf(ds, s.variableCode);
      if (!s.valueCodes.length) errors.push(`${what}: variabeln "${s.variableCode}" saknar värden.`);
      for (const v of s.valueCodes) {
        if (v === "*" && s.variableCode === plan.rank_over && plan.operation === "rank") continue;
        if (!codes.includes(v)) errors.push(`${what}: värdet "${v}" finns inte för "${s.variableCode}".`);
      }
      const isTime = s.variableCode === timeDim;
      if (isTime && speechDate)
        for (const v of s.valueCodes) {
          const end = periodEnd(v);
          if (end && end > speechDate) errors.push(`${what}: perioden "${v}" slutar ${end}, efter anförandet (${speechDate}); talaren kan inte ha avsett den.`);
        }
      const isRank = plan.operation === "rank" && s.variableCode === plan.rank_over;
      const change = ["absolute_change", "percent_change", "percentage_point_change"].includes(plan.operation);
      if (isTime && change && s.valueCodes.length !== 2) errors.push(`${what}: tidsvariabeln ska ha exakt två värden [från, till] för ${plan.operation}.`);
      if (isTime && !change && s.valueCodes.length !== 1) errors.push(`${what}: tidsvariabeln ska ha exakt ett värde för ${plan.operation}.`);
      if (!isTime && !isRank && s.valueCodes.length !== 1) errors.push(`${what}: variabeln "${s.variableCode}" ska ha exakt ett värde.`);
    }
    for (const d of dims) {
      if (seen.has(d)) continue;
      if (!ds.dimension[d].extension?.elimination) errors.push(`${what}: variabeln "${d}" måste anges (kan inte utelämnas).`);
    }
  };
  check(plan.selection, "selection");
  if (plan.operation === "share" || plan.operation === "ratio") {
    if (!plan.denominator.length) errors.push(`${plan.operation} kräver denominator.`);
    else check(plan.denominator, "denominator");
  }
  if (plan.complement && plan.operation !== "share" && plan.operation !== "level") errors.push(`complement kan bara användas med share eller level, inte ${plan.operation}.`);
  if (plan.operation === "rank") {
    if (!plan.rank_over || !dims.includes(plan.rank_over)) errors.push(`rank kräver rank_over med en variabel i tabellen.`);
    else if (!codesOf(ds, plan.rank_over).includes(plan.rank_target)) errors.push(`rank_target "${plan.rank_target}" finns inte för "${plan.rank_over}".`);
    if (!plan.selection.some((s) => s.variableCode === plan.rank_over && s.valueCodes.includes("*"))) errors.push(`rank_over-variabeln ska listas i selection med valueCodes ["*"].`);
  }
  return errors;
}

export interface PlanResult {
  query: StatQuery | null;
  decision: Plan["decision"];
  reasoningSv: string;
  candidates: CandidateTable[];
  metadata: JsonStat | null;
  usage: LlmUsage;
  attempts: number;
}

/**
 * Retrieve candidates, show the planner their metadata, and validate what it chooses. One retry
 * with better search terms if the model asks, and one with validation errors if codes were wrong.
 */
export async function planQuery(llm: Llm, claim: Claim, speech: Speech, opts: { model: string; candidates?: number; sources?: string[] }): Promise<PlanResult> {
  const n = opts.candidates ?? 6;
  let candidates = retrieve(claim, speech.date, [], 10, opts.sources);
  let usage = NO_LLM_USAGE;
  let attempts = 0;
  let errors: string[] = [];
  let searchedAgain = false;
  let lastReasoning = "";
  let lastDecision: Plan["decision"] = "ej_kontrollerbar";
  const metas = new Map<string, JsonStat>();
  for (let round = 0; round < 3; round++) {
    const top = candidates.slice(0, n);
    for (const c of top) if (!metas.has(c.id)) metas.set(c.id, await metadataFor(c.id));
    const blocks = top.map((c) => compactMetadata(c.id, metas.get(c.id)!, claim, speech.date));
    attempts++;
    const res = await structured(llm, { model: opts.model, system: PLAN_SYSTEM, user: planUser(claim, speech, blocks, errors), schema: PlanSchema, name: "plan", effort: "medium", maxTokens: 6000 });
    usage = addLlmUsage(usage, res.usage);
    const plan = res.data;
    if (!plan) return { query: null, decision: "ej_kontrollerbar", reasoningSv: "Modellen avböjde att planera en fråga.", candidates, metadata: null, usage, attempts };
    lastReasoning = plan.reasoning_sv;
    lastDecision = plan.decision;
    if (plan.decision !== "query") {
      if (plan.decision === "ej_kontrollerbar" && plan.retry_search_terms_sv.length && !searchedAgain) {
        searchedAgain = true;
        const more = retrieve(claim, speech.date, plan.retry_search_terms_sv, 10, opts.sources);
        const ids = new Set(candidates.slice(0, 2).map((c) => c.id));
        candidates = [...candidates.slice(0, 2), ...more.filter((c) => !ids.has(c.id))];
        errors = [];
        continue;
      }
      return { query: null, decision: plan.decision, reasoningSv: plan.reasoning_sv, candidates, metadata: null, usage, attempts };
    }
    const ds = metas.get(plan.table_id);
    if (!ds) {
      errors = [`Tabellen "${plan.table_id}" är inte en av kandidaterna.`];
      continue;
    }
    errors = validatePlan(plan, ds, speech.date);
    if (errors.length) {
      if (round === 2) break;
      continue;
    }
    const query: StatQuery = {
      tableId: plan.table_id,
      operation: plan.operation,
      selection: plan.selection,
      ...(plan.denominator.length ? { denominator: plan.denominator } : {}),
      ...(plan.operation === "rank" ? { rankOver: plan.rank_over, rankTarget: plan.rank_target } : {}),
      ...(plan.complement ? { complement: true } : {}),
      metadataNotesSv: plan.metadata_notes_sv,
      reasoningSv: plan.reasoning_sv,
      plannerModel: opts.model,
    };
    return { query, decision: "query", reasoningSv: plan.reasoning_sv, candidates, metadata: ds, usage, attempts };
  }
  return {
    query: null,
    decision: lastDecision === "query" ? "ej_kontrollerbar" : lastDecision,
    reasoningSv: errors.length ? `Frågan kunde inte valideras mot tabellens metadata: ${errors.join(" ")}` : lastReasoning,
    candidates,
    metadata: null,
    usage,
    attempts,
  };
}
