// The second extraction pass: statements without a number. Two kinds:
// - "påstående": a checkable statement of fact ("S röstade emot straffskärpningarna", "regeringen har
//   avskaffat karensavdraget"), read on trusted web pages like any web check.
// - "retorik": a rhetorical move or fallacy (a straw man, a false dilemma). It has no truth value; the
//   extractor names the move and the second check (lib/review.ts) must agree before it is shown.
// Figures stay with lib/extract.ts: this pass is told which sentences already hold a numeric claim.

import { z } from "zod";
import type { Llm } from "litmus/lib/llm";
import { locate } from "litmus/lib/text";
import { claimId, splitPassages } from "./extract";
import { structured, addLlmUsage, NO_LLM_USAGE, type LlmUsage } from "./llm";
import { STATEMENTS_SYSTEM, statementsUser } from "./prompts";
import type { Claim, Speech, Technique } from "./types";
import { TECHNIQUES } from "./types";

export const StatementsSchema = z.object({
  statements: z.array(
    z.object({
      kind: z.enum(["påstående", "retorik"]),
      quote: z.string(),
      claim_sv: z.string(),
      period_sv: z.string(),
      technique: z.enum(["ingen", ...TECHNIQUES] as [string, ...string[]]),
      explanation_sv: z.string(),
      target_sv: z.string(),
      likely_source_sv: z.string(),
    }),
  ),
});

export type StatementItem = z.infer<typeof StatementsSchema>["statements"][number];

/**
 * Claims from the model's items, located in the text. Items that can't be found verbatim are
 * dropped (a statement the reader can't see in the text is no use), as are rhetoric items without a
 * named technique and fact items that only repeat a sentence a numeric claim already covers.
 */
export function toClaims(speech: Speech, items: StatementItem[], opts: { model: string; passage?: { text: string; offset: number }; numericSpans?: [number, number][] }): Claim[] {
  const out: Claim[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const quote = item.quote.trim();
    const claimSv = item.claim_sv.trim();
    if (!quote || !claimSv) continue;
    const p = opts.passage;
    const inPassage = p ? locate(p.text, quote) : null;
    const at = inPassage ? [p!.offset + inPassage[0], p!.offset + inPassage[1]] : locate(speech.text, quote);
    if (!at) continue;
    const [charStart, charEnd] = at;
    if (item.kind === "retorik" && item.technique === "ingen") continue;
    // A fact item that sits inside a numeric claim's quote is the same claim found twice.
    if (item.kind === "påstående" && opts.numericSpans?.some(([s, e]) => charStart >= s && charEnd <= e)) continue;
    const label = item.kind === "retorik" ? `retorik:${item.technique}` : `påstående:${claimSv}`;
    const id = claimId(speech.id, quote, label);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      claimId: id,
      speechId: speech.id,
      quote,
      charStart,
      charEnd,
      numberText: "",
      stated: null,
      quantitySv: claimSv,
      populationSv: "",
      periodSv: item.period_sv.trim() || "okänd",
      comparisonPeriodSv: "",
      claimType: "level",
      topic: "annat",
      eligible: true,
      notesSv: item.likely_source_sv.trim(),
      searchTermsSv: [],
      kind: item.kind,
      ...(item.kind === "retorik" ? { rhetoric: { technique: item.technique as Technique, explanationSv: item.explanation_sv.trim(), targetSv: item.target_sv.trim() } } : {}),
      extractorModel: opts.model,
    });
  }
  return out;
}

/** Find statements of fact without a number, and rhetorical moves, in a text. */
export async function extractStatements(llm: Llm, speech: Speech, opts: { model: string; numeric: Claim[]; context?: string }): Promise<{ claims: Claim[]; usage: LlmUsage }> {
  const passages = splitPassages(speech.text);
  const numericSpans = opts.numeric.filter((c) => c.charStart >= 0).map((c) => [c.charStart, c.charEnd] as [number, number]);
  const results = await Promise.all(
    passages.map((p) => {
      const covered = opts.numeric.filter((c) => c.charStart >= p.offset && c.charEnd <= p.offset + p.text.length).map((c) => c.quote);
      return structured(llm, { model: opts.model, system: STATEMENTS_SYSTEM, user: statementsUser(speech, p.text, covered, opts.context), schema: StatementsSchema, name: "statements", effort: "medium" });
    }),
  );
  let usage = NO_LLM_USAGE;
  const claims: Claim[] = [];
  const ids = new Set<string>();
  results.forEach((res, i) => {
    usage = addLlmUsage(usage, res.usage);
    for (const c of toClaims(speech, res.data?.statements ?? [], { model: opts.model, passage: passages[i], numericSpans })) {
      if (ids.has(c.claimId)) continue;
      ids.add(c.claimId);
      claims.push(c);
    }
  });
  claims.sort((a, b) => a.charStart - b.charStart);
  return { claims, usage };
}
