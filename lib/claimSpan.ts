// Where a claim's number phrase sits. One sentence often holds several claims ("Över 70 procent av
// svenska folket, och nio av tio lärare, ..."): the extractor makes one claim per number, each
// quoting the whole sentence. To tell them apart, the speech view marks the number phrase and the
// cards emphasise it. Shared by the server and the browser; no model, no I/O.

import { locate } from "litmus/lib/text";
import type { Claim } from "./types";

type Span = Pick<Claim, "quote" | "numberText" | "charStart" | "charEnd">;

/** The number phrase's [start, end) inside the quote, or null if the model paraphrased it. */
export function numberInQuote(c: Pick<Claim, "quote" | "numberText">): [number, number] | null {
  return c.numberText ? locate(c.quote, c.numberText) : null;
}

/** The number phrase's [start, end) in the speech text, or the whole quote when it isn't there. */
export function numberSpan(text: string, c: Span): [number, number] {
  if (c.charStart < 0 || !c.numberText) return [c.charStart, c.charEnd];
  const at = locate(text, c.numberText, c.charStart);
  return at && at[1] <= c.charEnd ? at : [c.charStart, c.charEnd];
}

/**
 * The span to mark in the speech for each claim: the quote, except where quotes overlap, where
 * each claim marks only its number phrase so that every claim stays visible and clickable.
 */
export function markSpans<T extends { claim: Span }>(text: string, items: T[]): { start: number; end: number; item: T }[] {
  const located = items.filter((it) => it.claim.charStart >= 0 && it.claim.charEnd <= text.length);
  const overlaps = (a: Span, b: Span) => a.charStart < b.charEnd && b.charStart < a.charEnd;
  const spans = located.map((item) => {
    const shared = located.some((o) => o !== item && overlaps(o.claim, item.claim));
    const [start, end] = shared ? numberSpan(text, item.claim) : [item.claim.charStart, item.claim.charEnd];
    return { start, end, item };
  });
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: typeof spans = [];
  let last = 0;
  for (const s of spans) {
    if (s.start < last) continue; // still overlapping (same number twice): keep the first
    out.push(s);
    last = s.end;
  }
  return out;
}
