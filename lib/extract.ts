// Stage 2: find explicit numerical claims in a speech. The model quotes spans and names the number
// phrase; code locates the span and parses the number.

import crypto from "node:crypto";
import { z } from "zod";
import type { Llm } from "litmus/lib/llm";
import { locate } from "litmus/lib/text";
import { addLlmUsage, NO_LLM_USAGE, structured, type LlmUsage } from "./llm";
import { parseSwedishNumber } from "./numbers";
import { EXTRACT_SYSTEM, extractUser } from "./prompts";
import type { Claim, ClaimKind, ClaimType, Speech, Topic, Unit } from "./types";
import { CLAIM_TYPES, NUMERIC_CLAIM_KINDS, TOPICS } from "./types";

export const ExtractionSchema = z.object({
  claims: z.array(
    z.object({
      quote: z.string(),
      number_text: z.string(),
      quantity_sv: z.string(),
      population_sv: z.string(),
      period_sv: z.string(),
      comparison_period_sv: z.string(),
      claim_type: z.enum(CLAIM_TYPES as [ClaimType, ...ClaimType[]]),
      direction: z.enum(["upp", "ned", "ingen"]),
      topic: z.enum(TOPICS as [Topic, ...Topic[]]),
      eligible: z.boolean(),
      notes_sv: z.string(),
      search_terms_sv: z.array(z.string()),
      kind: z.enum(NUMERIC_CLAIM_KINDS as [ClaimKind, ...ClaimKind[]]),
      proposer_sv: z.string(),
    }),
  ),
});

/** Split a speech into passages of at most `max` characters at sentence ends. */
export function splitPassages(text: string, max = 4000): { text: string; offset: number }[] {
  const out: { text: string; offset: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + max);
    if (end < text.length) {
      // Cut after the last sentence end before the limit, so a claim isn't split.
      const window = text.slice(start, end);
      const m = window.match(/[.!?](?=\s)(?![^]*[.!?](?=\s))/);
      const cut = m?.index !== undefined ? start + m.index + 1 : -1;
      if (cut > start + max / 3) end = cut;
    }
    out.push({ text: text.slice(start, end), offset: start });
    start = end;
    while (start < text.length && /\s/.test(text[start])) start++;
  }
  return out;
}

export const claimId = (speechId: string, quote: string, numberText: string) =>
  "c_" + crypto.createHash("sha256").update(`${speechId}\n${quote}\n${numberText}`).digest("hex").slice(0, 16);

/** The unit to assume when the number phrase carries none, from the claim's wording. */
function defaultUnit(item: { claim_type: ClaimType; quantity_sv: string; number_text: string }): Unit | undefined {
  const q = item.quantity_sv.toLowerCase();
  if (item.claim_type === "percent_change" || item.claim_type === "share") return "procent";
  if (item.claim_type === "percentage_point_change") return "procentenheter";
  if (/\bantal|personer|invånare|folkmängd|sysselsatta|arbetslösa|född|invandr|utvandr/.test(q)) return "antal";
  if (/procent|andel|\bgrad\b|(arbetslöshets|sysselsättnings|arbetskrafts|födelse|döds)tal|inflation|ränta/.test(q)) return "procent";
  if (/kronor|lön|inkomst|pris|bnp|skuld/.test(q)) return "kronor";
  return undefined;
}

export interface ExtractResult {
  claims: Claim[];
  usage: LlmUsage;
  passages: number;
}

/** A party code, "regeringen" or "okänd", from whatever the model wrote. */
/**
 * True when a proposal's figure is the starting point of a change, not the proposal: "7,4
 * miljarder" in "går från 7,4 miljarder till 4 miljarder". Compared as if proposed, the old level
 * looks like the speaker's error.
 */
export function isStartingValue(quote: string, numberText: string): boolean {
  const at = locate(quote, numberText);
  if (!at) return false;
  return /\bfrån\s*$/i.test(quote.slice(0, at[0])) && /^[^.;!?]{0,40}?\btill\s+(?:cirka\s+|omkring\s+|drygt\s+|knappt\s+|ungefär\s+)?\d/i.test(quote.slice(at[1]));
}

export function normalizeProposer(raw: string): string {
  const t = raw.trim();
  const code = t.toUpperCase();
  if (["S", "M", "SD", "V", "C", "KD", "L", "MP"].includes(code)) return code;
  if (/regering|tidö/i.test(t)) return "regeringen";
  return "okänd";
}

export async function extractClaims(llm: Llm, speech: Speech, opts: { model: string; onPassages?: (n: number) => void; context?: string }): Promise<ExtractResult> {
  const passages = splitPassages(speech.text);
  opts.onPassages?.(passages.length);
  const claims: Claim[] = [];
  const seen = new Set<string>();
  let usage = NO_LLM_USAGE;
  // Passages of one speech are extracted concurrently; there are rarely more than three.
  const results = await Promise.all(
    passages.map((p) =>
      structured(llm, { model: opts.model, system: EXTRACT_SYSTEM, user: extractUser(speech, p.text, opts.context), schema: ExtractionSchema, name: "claims", effort: "medium" }),
    ),
  );
  results.forEach((res, i) => {
    usage = addLlmUsage(usage, res.usage);
    const p = passages[i];
    for (const item of res.data?.claims ?? []) {
      const quote = item.quote.trim();
      const numberText = item.number_text.trim();
      if (!quote || !numberText) continue;
      const id = claimId(speech.id, quote, numberText);
      if (seen.has(id)) continue;
      seen.add(id);
      const at = locate(p.text, quote) ?? locate(speech.text, quote);
      const inPassage = at && at[1] <= p.text.length && locate(p.text, quote) !== null;
      const [charStart, charEnd] = at ? (inPassage ? [p.offset + at[0], p.offset + at[1]] : at) : [-1, -1];
      // The number phrase should sit inside the quote; if the model paraphrased it, fall back to the quote itself.
      const inQuote = locate(quote, numberText);
      const phrase = inQuote ? numberText : quote;
      const before = inQuote ? quote.slice(0, inQuote[0]) : "";
      const stated = parseSwedishNumber(phrase, { defaultUnit: defaultUnit(item), before });
      const startingValue = item.kind === "förslag" && isStartingValue(quote, numberText);
      claims.push({
        claimId: id,
        speechId: speech.id,
        quote,
        charStart,
        charEnd,
        numberText,
        stated,
        quantitySv: item.quantity_sv.trim(),
        populationSv: item.population_sv.trim() || "Sverige",
        periodSv: item.period_sv.trim() || "okänd",
        comparisonPeriodSv: item.comparison_period_sv.trim(),
        claimType: item.claim_type,
        ...(item.claim_type === "comparison" && item.direction !== "ingen" ? { direction: item.direction } : {}),
        topic: item.topic,
        eligible: item.eligible && !startingValue,
        notesSv: startingValue ? [item.notes_sv.trim(), "Utgångsvärdet i en förändring (från … till …), inte själva förslaget."].filter(Boolean).join(" ") : item.notes_sv.trim(),
        searchTermsSv: item.search_terms_sv.map((s) => s.trim()).filter(Boolean).slice(0, 8),
        kind: item.kind,
        ...(item.kind === "förslag" ? { proposerSv: normalizeProposer(item.proposer_sv) } : {}),
        extractorModel: opts.model,
      });
    }
  });
  claims.sort((a, b) => a.charStart - b.charStart);
  return { claims, usage, passages: passages.length };
}
