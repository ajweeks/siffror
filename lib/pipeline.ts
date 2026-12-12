// The whole chain for one speech: extract → retrieve → plan → fetch → compute → compare, emitting
// an Evidence bundle per claim as it finishes.

import type { Llm } from "litmus/lib/llm";
import { describeError } from "litmus/lib/llm";
import { compare, compareDirection, judge, toComputedUnit } from "./compare";
import { koladaTitle, metadataFor, variantTables } from "./catalogue";
import { formatSv } from "./numbers";
import { parseTableId } from "./stats";
import { ComputeError, runQuery } from "./compute";
import { extractClaims } from "./extract";
import { extractStatements } from "./statements";
import { addLlmUsage, NO_LLM_USAGE, type LlmUsage } from "./llm";
import { planQuery } from "./plan";
import { checkProposal } from "./proposals";
import { replyContext } from "./riksdag";
import { DEFAULT_SOURCE_SETTINGS, figureDomains, PARTY_SITES, type SourceSettings } from "./sources";
import type { Claim, Comparison, Counterpart, Evidence, SiffrorEvent, Speech, StatQuery, Unit, Verdict } from "./types";
import { applyReview, DEFAULT_REVIEWER, NEEDS_REVIEW, reviewEvidence } from "./review";
import { PIPELINE_VERSION } from "./version";
import { webCheck } from "./webcheck";
import { semaphore } from "litmus/lib/factcheck";

export interface PipelineOptions {
  llm: Llm;
  extractorModel: string;
  plannerModel: string;
  emit?: (e: SiffrorEvent) => void;
  /** Claims checked at once (the sources' rate limits are the real bound). */
  concurrency?: number;
  /** Which sources may be used; default all, with the web fallback on. */
  sources?: SourceSettings;
  /**
   * The model for the second check on claims judged wrong (lib/review.ts); default
   * DEFAULT_REVIEWER. `null` skips it, for evals that measure the raw pipeline only.
   */
  reviewerModel?: string | null;
  /**
   * What the speech answers, for the extractor ("de vill skära ned…" needs to know who "de" are).
   * Default: for a replik, the speech before it in the debate.
   */
  context?: string;
  /**
   * The statement this one contradicts, from another speaker in the same debate: the web check
   * then looks for both sides' sources (lib/contradictions.ts).
   */
  counterpart?: Counterpart;
}

/** A period the speaker didn't give. */
const unknownPeriod = (p: string) => !p || /^okänd/i.test(p);
const CHANGE_OPERATIONS = ["absolute_change", "percent_change", "percentage_point_change"];

/** Which verdict an ineligible claim gets from the extractor's notes. */
function ineligibleVerdict(claim: Claim): { verdict: Verdict; reasonSv: string } {
  const n = claim.notesSv.toLowerCase();
  const otherSource = /brå|arbetsförmedling|skolverk|socialstyrelse|migrationsverk|försäkringskassa|statsbudget|budget|riksbank|regering|myndighet|källa|opinion|mätning|sifo|novus|eurostat|oecd|fn\b|who\b|ekonomistyrningsverket|konjunkturinstitut|pensionsmyndighet|polisen|kriminalvård|trafikverk|energimyndighet|naturvårdsverk|skatteverk/;
  if (otherSource.test(n)) return { verdict: "annan_källa", reasonSv: claim.notesSv || "Troligen en annan källa än SCB." };
  return { verdict: "ej_kontrollerbar", reasonSv: claim.notesSv || "Påståendet kan inte kontrolleras mot SCB:s statistik." };
}

const empty = (claim: Claim): Evidence => ({
  version: PIPELINE_VERSION,
  claim,
  stage: "extracted",
  candidates: [],
  query: null,
  computation: null,
  comparison: null,
  verdict: null,
  basis: "ingen",
  reasonSv: null,
  error: null,
  cost: NO_LLM_USAGE,
  web: null,
  ms: 0,
});

/**
 * When no table settled the claim, let the web fallback read trusted pages. Runs only for claims
 * the extractor thought checkable: no table covered them, or another official source publishes them.
 */
async function tryWeb(ev: Evidence, speech: Speech, opts: PipelineOptions) {
  const sources = opts.sources ?? DEFAULT_SOURCE_SETTINGS;
  const domains = figureDomains(sources.webDomains);
  if (!sources.webFallback || !domains.length || !ev.claim.stated) return;
  if (ev.verdict !== "ej_kontrollerbar" && ev.verdict !== "annan_källa") return;
  // Claims the extractor set aside (targets, the speaker's own calculations, anecdotes, polls, rule
  // amounts) stay unchecked: the extractor keeps figures other official sources publish eligible.
  if (!ev.claim.eligible) return;
  try {
    const { web, cost } = await webCheck(opts.llm, opts.plannerModel, ev.claim, speech, domains);
    ev.cost = addLlmUsage(ev.cost, cost);
    ev.web = web;
    if (web.verdict !== "ej_kontrollerbar") {
      ev.verdict = web.verdict;
      ev.basis = "webb";
      ev.reasonSv = web.summarySv;
    }
  } catch (err) {
    ev.error = `Webbkontrollen misslyckades: ${describeError(err)}`;
  }
}

/** Domains the web fallback may read for a proposal: the proposer's own site, Riksdagen and the government. */
export function proposalDomains(claim: Claim, sources: SourceSettings): string[] {
  const party = claim.proposerSv ? PARTY_SITES[claim.proposerSv] : undefined;
  return [...(party ? [party.domain] : []), ...["riksdagen.se", "regeringen.se"].filter((d) => sources.webDomains.includes(d))];
}

/**
 * A proposal claim: read the proposer's motions or the government's propositions (lib/proposals.ts),
 * and when they don't state the figure, the proposer's own web pages.
 */
async function checkProposalClaim(ev: Evidence, speech: Speech, opts: PipelineOptions, stage: (s: Evidence["stage"]) => void) {
  const sources = opts.sources ?? DEFAULT_SOURCE_SETTINGS;
  const claim = ev.claim;
  if (!sources.documents) {
    ev.verdict = "ej_kontrollerbar";
    ev.reasonSv = "Påståendet gäller ett förslag, och kontrollen mot riksdagsdokument är avstängd.";
    return;
  }
  if (!claim.proposerSv || claim.proposerSv === "okänd") {
    ev.verdict = "ej_kontrollerbar";
    ev.reasonSv = "Påståendet gäller ett förslag, men det framgår inte vems.";
    return;
  }
  stage("fetching");
  const out = await checkProposal(opts.llm, opts.plannerModel, claim, speech);
  if (out.usage) ev.cost = addLlmUsage(ev.cost, out.usage);
  ev.proposal = out.proposal;
  ev.comparison = out.comparison;
  ev.verdict = out.verdict;
  ev.reasonSv = out.reasonSv;
  ev.basis = out.comparison ? "dokument" : "ingen";
  if (ev.verdict !== "ej_kontrollerbar" || !sources.webFallback) return;
  const domains = proposalDomains(claim, sources);
  if (!domains.length) return;
  try {
    const { web, cost } = await webCheck(opts.llm, opts.plannerModel, claim, speech, domains, "förslag", opts.counterpart);
    ev.cost = addLlmUsage(ev.cost, cost);
    ev.web = web;
    if (web.verdict !== "ej_kontrollerbar") {
      ev.verdict = web.verdict;
      ev.basis = "webb";
      ev.reasonSv = web.summarySv;
    }
  } catch (err) {
    ev.error = `Webbkontrollen misslyckades: ${describeError(err)}`;
  }
}

/** A statement of fact without a number: read on trusted web pages, at the same bar as any web check. */
async function checkStatement(ev: Evidence, speech: Speech, opts: PipelineOptions, stage: (s: Evidence["stage"]) => void) {
  const sources = opts.sources ?? DEFAULT_SOURCE_SETTINGS;
  ev.verdict = "ej_kontrollerbar";
  ev.reasonSv = "Påståendet har inga siffror och kan bara läsas mot webbkällor, och webbkontrollen är avstängd.";
  if (!sources.webFallback || !sources.webDomains.length) return;
  stage("fetching");
  try {
    const { web, cost } = await webCheck(opts.llm, opts.plannerModel, ev.claim, speech, sources.webDomains, "påstående", opts.counterpart);
    ev.cost = addLlmUsage(ev.cost, cost);
    ev.web = web;
    ev.reasonSv = web.summarySv;
    if (web.verdict !== "ej_kontrollerbar") {
      ev.verdict = web.verdict;
      ev.basis = "webb";
    }
  } catch (err) {
    ev.error = `Webbkontrollen misslyckades: ${describeError(err)}`;
  }
}

/**
 * Two periods compared without a figure ("statsskulden var högre då än nu"): the planner finds the
 * figure as a change from the earlier period to the later, and code judges the direction only.
 */
async function checkComparison(ev: Evidence, claim: Claim, speech: Speech, opts: PipelineOptions, stage: (s: Evidence["stage"]) => void) {
  if (!claim.direction) {
    ev.verdict = "ej_kontrollerbar";
    ev.reasonSv = "Påståendet jämför två tidpunkter, men det framgår inte åt vilket håll.";
    return;
  }
  if (unknownPeriod(claim.comparisonPeriodSv)) {
    ev.verdict = "ej_kontrollerbar";
    ev.reasonSv = "Påståendet jämför med en tidigare tidpunkt som inte framgår.";
    return;
  }
  const asChange: Claim = { ...claim, claimType: "absolute_change", periodSv: unknownPeriod(claim.periodSv) ? "senaste" : claim.periodSv };
  stage("planning");
  const sources = opts.sources ?? DEFAULT_SOURCE_SETTINGS;
  const plan = await planQuery(opts.llm, asChange, speech, { model: opts.plannerModel, sources: sources.structured });
  ev.cost = addLlmUsage(ev.cost, plan.usage);
  ev.candidates = plan.candidates.slice(0, 10);
  if (!plan.query || !plan.metadata || !CHANGE_OPERATIONS.includes(plan.query.operation)) {
    ev.verdict = plan.decision === "annan_källa" ? "annan_källa" : "ej_kontrollerbar";
    ev.reasonSv = plan.query ? "Ingen jämförelse mellan två perioder kunde göras i tabellen." : plan.reasoningSv;
    return;
  }
  ev.query = plan.query;
  stage("fetching");
  const { computation, probes } = await runQuery(plan.query, plan.metadata);
  ev.computation = computation;
  ev.comparison = compareDirection(claim, plan.query, plan.metadata, computation, probes, speech.date);
  ev.verdict = ev.comparison.verdict;
  ev.basis = ev.verdict === "ej_kontrollerbar" ? "ingen" : "beräknad";
}

/**
 * A Kolada figure that misses may fit the same measure counted another way (pupils by home
 * municipality rather than by the school's, municipal schools only). Each variant is fetched with the
 * same cells; one that fits becomes an alternative, as another period or group in the same table
 * would, so the second check sees it. The verdict itself is left to that check.
 */
async function koladaVariants(claim: Claim, q: StatQuery, comparison: Comparison) {
  if (comparison.verdict !== "stämmer_inte" || !claim.stated || parseTableId(q.tableId).source !== "kolada") return;
  let best: { label: string; value: number; unit: Unit; off: number } | null = null;
  for (const v of variantTables(q.tableId)) {
    try {
      const code = parseTableId(v.id).table;
      const vq: StatQuery = { ...q, tableId: v.id, selection: q.selection.map((s) => (s.variableCode === "ContentsCode" ? { ...s, valueCodes: [code] } : s)) };
      const { computation } = await runQuery(vq, await metadataFor(v.id));
      const stated = toComputedUnit(claim.stated, computation.resultUnit);
      if (!stated || judge(stated, computation.result).verdict !== "stämmer") continue;
      const off = Math.abs(computation.result - stated.value);
      if (!best || off < best.off) best = { label: koladaTitle(v.label), value: computation.result, unit: computation.resultUnit, off };
    } catch {
      // A variant that can't be fetched is skipped; the verdict stands for the second check.
    }
  }
  if (!best) return;
  comparison.alternatives.unshift({ dimensionSv: "nyckeltal", label: best.label, value: best.value });
  comparison.errorType = "fel_definition";
  comparison.explanationSv += ` Siffran matchar i stället nyckeltalet "${best.label}" (${formatSv(best.value, best.unit, 2)}).`;
}

/** Run the evidence chain for one extracted claim. Never throws: failures land in `error`. */
export async function checkClaim(claim: Claim, speech: Speech, opts: PipelineOptions, onStage?: (e: Evidence) => void): Promise<Evidence> {
  const started = Date.now();
  const ev = empty(claim);
  if (opts.counterpart) ev.counterpart = opts.counterpart;
  const stage = (s: Evidence["stage"]) => {
    ev.stage = s;
    ev.ms = Date.now() - started;
    onStage?.({ ...ev });
  };
  // Before any verdict that accuses the speaker is final, the second check must agree.
  const reviewed = async () => {
    const model = opts.reviewerModel === undefined ? DEFAULT_REVIEWER : opts.reviewerModel;
    if (!model || !ev.verdict || !NEEDS_REVIEW.has(ev.verdict)) return;
    stage("reviewing");
    const { review, usage } = await reviewEvidence(opts.llm, model, ev, speech);
    if (usage) ev.cost = addLlmUsage(ev.cost, usage);
    applyReview(ev, review);
  };
  try {
    // A rhetorical move has no truth value: the extractor names it and the second check decides.
    if (claim.kind === "retorik") {
      ev.verdict = claim.rhetoric ? "retorik" : "ej_kontrollerbar";
      ev.reasonSv = claim.rhetoric?.explanationSv ?? null;
      await reviewed();
      stage("done");
      return ev;
    }
    if (claim.kind === "påstående") {
      await checkStatement(ev, speech, opts, stage);
      await reviewed();
      stage("done");
      return ev;
    }
    if (!claim.eligible) {
      Object.assign(ev, ineligibleVerdict(claim));
      stage("done");
      return ev;
    }
    if (claim.claimType === "comparison") {
      await checkComparison(ev, claim, speech, opts, stage);
      await reviewed();
      stage("done");
      return ev;
    }
    if (!claim.stated) {
      ev.verdict = "ej_kontrollerbar";
      ev.reasonSv = `Talet "${claim.numberText}" kunde inte tolkas som en siffra.`;
      await reviewed();
      stage("done");
      return ev;
    }
    // A proposal is checked against the proposer's documents, not a statistics table. "Höjer med
    // 400 kronor" is the proposal itself, so a change without a start period is fine here.
    if (claim.kind === "förslag") {
      await checkProposalClaim(ev, speech, opts, stage);
      await reviewed();
      stage("done");
      return ev;
    }
    const isChange = CHANGE_OPERATIONS.includes(claim.claimType);
    // "2016–2025" in the period field of a change claim is really start and end.
    const span = claim.periodSv.match(/^\s*(\d{4}(?:[MK]\d{1,2})?)\s*[–-]\s*(\d{4}(?:[MK]\d{1,2})?)\s*$/);
    if (isChange && unknownPeriod(claim.comparisonPeriodSv) && span) claim = { ...claim, comparisonPeriodSv: span[1], periodSv: span[2] };
    if (isChange && unknownPeriod(claim.comparisonPeriodSv)) {
      ev.verdict = "ej_kontrollerbar";
      ev.reasonSv = "Förändringens startperiod framgår inte av påståendet, så den kan inte räknas om.";
      await reviewed();
      stage("done");
      return ev;
    }
    // A level with no stated period means "now": the latest figure available at the speech.
    if (!isChange && unknownPeriod(claim.periodSv)) claim = { ...claim, periodSv: "senaste" };
    stage("planning");
    const sources = opts.sources ?? DEFAULT_SOURCE_SETTINGS;
    const plan = await planQuery(opts.llm, claim, speech, { model: opts.plannerModel, sources: sources.structured });
    ev.cost = addLlmUsage(ev.cost, plan.usage);
    ev.candidates = plan.candidates.slice(0, 10);
    if (!plan.query || !plan.metadata) {
      ev.verdict = plan.decision === "annan_källa" ? "annan_källa" : "ej_kontrollerbar";
      ev.reasonSv = plan.reasoningSv;
      await tryWeb(ev, speech, opts);
      await reviewed();
      stage("done");
      return ev;
    }
    ev.query = plan.query;
    stage("fetching");
    const { computation, probes } = await runQuery(plan.query, plan.metadata);
    ev.computation = computation;
    ev.comparison = compare(claim, plan.query, plan.metadata, computation, probes, speech.date);
    await koladaVariants(claim, plan.query, ev.comparison);
    ev.verdict = ev.comparison.verdict;
    ev.basis = ev.verdict === "ej_kontrollerbar" ? "ingen" : "beräknad";
    if (ev.verdict === "ej_kontrollerbar") await tryWeb(ev, speech, opts);
    await reviewed();
    stage("done");
  } catch (err) {
    ev.error = err instanceof ComputeError ? err.message : describeError(err);
    if (err instanceof ComputeError) {
      ev.verdict = "ej_kontrollerbar";
      ev.reasonSv = err.message;
      await tryWeb(ev, speech, opts);
    }
    await reviewed();
    stage("error");
  } finally {
    ev.ms = Date.now() - started;
  }
  return ev;
}

export interface SpeechResult {
  speech: Speech;
  evidence: Evidence[];
  usage: LlmUsage;
  ms: number;
}

/** Check every numerical claim in a speech. Evidence is emitted as each claim finishes. */
export async function checkSpeech(speech: Speech, opts: PipelineOptions): Promise<SpeechResult> {
  const started = Date.now();
  const emit = opts.emit ?? (() => {});
  emit({ type: "speech", speech });
  const context = opts.context ?? replyContext(speech);
  const extracted = await extractClaims(opts.llm, speech, { model: opts.extractorModel, context, onPassages: (n) => emit({ type: "extracting", passages: n }) });
  let usage = extracted.usage;
  for (const c of extracted.claims) emit({ type: "claim", evidence: empty(c) });
  const claims = [...extracted.claims];
  if ((opts.sources ?? DEFAULT_SOURCE_SETTINGS).statements) {
    const found = await extractStatements(opts.llm, speech, { model: opts.extractorModel, numeric: extracted.claims, context });
    usage = addLlmUsage(usage, found.usage);
    for (const c of found.claims) emit({ type: "claim", evidence: empty(c) });
    claims.push(...found.claims);
  }
  const limit = semaphore(opts.concurrency ?? 3);
  const evidence = await Promise.all(
    claims.map((c) =>
      limit(async () => {
        const ev = await checkClaim(c, speech, opts, (partial) => emit({ type: "claim", evidence: partial }));
        usage = addLlmUsage(usage, ev.cost);
        return ev;
      }),
    ),
  );
  emit({ type: "end" });
  return { speech, evidence, usage, ms: Date.now() - started };
}
