// Excerpts of texts that aren't Riksdag speeches, for the public site. A debate article belongs to
// its newspaper and writer: quoting the sentences a fact-check is about is fair, republishing the
// whole article is not. So the published site shows only the sentences holding a checked claim,
// with "[…]" between them and a link to the original, and moves each claim's offsets to match.
// Riksdag speeches (free to reuse with attribution) are always shown whole. No I/O.

import type { Speech } from "./types";
import { FULL_TEXT_KINDS } from "./types";

/** Sites that republish texts for anyone to read: the Government Offices' debate articles, current and archived. */
const REPUBLISHED_ON = ["regeringen.se"];

/**
 * Whether the published site shows a text whole: Riksdag speeches, the kinds in FULL_TEXT_KINDS
 * (press releases, posts), and texts whose link is the government's own full copy (a minister's
 * debate article on regeringen.se or arkiv.regeringen.se, which the Government Offices
 * republishes in full). Everything else is excerpted.
 */
export function showsWhole(s: Pick<Speech, "source" | "url">): boolean {
  if (!s.source || FULL_TEXT_KINDS.has(s.source.kind)) return true;
  let host = "";
  try {
    host = new URL(s.url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return REPUBLISHED_ON.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Separates excerpts; a paragraph of its own in the speech view. */
export const EXCERPT_GAP = "[…]";

/** Characters that may follow a sentence's full stop: closing quotes and brackets. */
const CLOSERS = `"”»’)`;

/** [start, end) of the whole sentence or sentences holding text[start, end), within its paragraph. */
export function sentenceBounds(text: string, start: number, end: number): [number, number] {
  const before = text.slice(0, start);
  let a = 0;
  for (const m of before.matchAll(new RegExp(`[.!?…][${CLOSERS}]*\\s+|\\n`, "g"))) a = m.index + m[0].length;
  // A quote that already ends with its full stop ends the sentence there.
  if (/[.!?…]/.test(text[end - 1] ?? "")) {
    let b = end;
    while (b < text.length && CLOSERS.includes(text[b])) b++;
    return [a, b];
  }
  const after = text.slice(end).match(new RegExp(`[.!?…][${CLOSERS}]*(?=\\s|$)|\\n`));
  const b = after?.index === undefined ? text.length : end + after.index + (after[0] === "\n" ? 0 : after[0].length);
  return [a, b];
}

export interface Excerpt {
  text: string;
  /** A span's position in the excerpt, or null when it isn't in it. */
  move: (start: number, end: number) => [number, number] | null;
}

/** The sentences holding the given spans, joined by "[…]" paragraphs, and a way to move offsets into them. */
export function excerpt(text: string, spans: [number, number][]): Excerpt {
  const ranges = spans
    .filter(([s, e]) => s >= 0 && e <= text.length && s < e)
    .map(([s, e]) => sentenceBounds(text, s, e))
    .sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const parts: string[] = [];
  const placed: { from: number; to: number; at: number }[] = [];
  let length = 0;
  const add = (s: string) => {
    parts.push(s);
    length += s.length;
  };
  merged.forEach(([s, e], i) => {
    if (i > 0 || s > 0) add(`${i > 0 ? "\n\n" : ""}${EXCERPT_GAP}\n\n`);
    placed.push({ from: s, to: e, at: length });
    add(text.slice(s, e));
  });
  if (merged.length && merged[merged.length - 1][1] < text.trimEnd().length) add(`\n\n${EXCERPT_GAP}`);
  return {
    text: parts.join(""),
    move: (start, end) => {
      const p = placed.find((r) => start >= r.from && end <= r.to);
      return p ? [p.at + start - p.from, p.at + end - p.from] : null;
    },
  };
}
