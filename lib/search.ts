// One search box for the whole record. The query is read in two steps:
//  1. facets: party ("S", "moderaterna"), format ("debattartikel", "riksdagen"), verdict ("fel",
//     "retorik") and date ("2026", "november 2026", "2026-11-30") become filters, and are shown as
//     chips the reader can remove;
//  2. the rest is matched fuzzily against people, texts and statements: case and å/ä/ö folded, word
//     prefixes ("arbetslös" finds "arbetslösheten"), parts of compounds ("skatt" finds
//     "inkomstskatten") and small typos ("akesson", "anderson").
// Every word must match somewhere; if none does, the best partial matches are shown instead.

import { personKey, type RecordRow } from "./repository";
import { TECHNIQUE_LABEL, TEXT_KIND_LABEL, VERDICT_LABEL, type TextKind, type Verdict } from "./types";

export const PARTY_CODES = ["S", "M", "SD", "V", "C", "KD", "MP", "L"] as const;
const PARTY_WORDS: [string, string][] = [
  ["socialdemokrat", "S"],
  ["sosse", "S"],
  ["moderat", "M"],
  ["sverigedemokrat", "SD"],
  ["vansterpart", "V"],
  ["centerpart", "C"],
  ["kristdemokrat", "KD"],
  ["miljopart", "MP"],
  ["liberal", "L"],
];

/** "riksdag" stands for Riksdag speeches, which carry no source kind. */
export type Format = TextKind | "riksdag";
const FORMAT_WORDS: [string, Format][] = [
  ["debattartikel", "debattartikel"],
  ["debattartiklar", "debattartikel"],
  ["artikel", "debattartikel"],
  ["artiklar", "debattartikel"],
  ["debatt", "debatt"],
  ["partiledardebatt", "debatt"],
  ["pressmeddelande", "pressmeddelande"],
  ["inlagg", "sociala_medier"],
  ["sociala", "sociala_medier"],
  ["tweet", "sociala_medier"],
  ["intervju", "tal"],
  ["tal", "tal"],
  ["riksdag", "riksdag"],
  ["riksdagen", "riksdag"],
  ["anforande", "riksdag"],
];
const FORMAT_LABEL: Record<Format, string> = { ...TEXT_KIND_LABEL, riksdag: "Riksdagen" };

/** Verdict words, each standing for a group of verdicts. */
const VERDICT_WORDS: [string, Verdict[], string][] = [
  ["fel", ["stämmer_inte", "vilseledande"], "Fel"],
  ["felaktig", ["stämmer_inte", "vilseledande"], "Fel"],
  ["vilseledande", ["vilseledande"], VERDICT_LABEL.vilseledande],
  ["ifragasatt", ["ifrågasatt"], VERDICT_LABEL.ifrågasatt],
  ["stammer", ["stämmer", "stämmer_ungefär"], "Stämmer"],
  ["korrekt", ["stämmer", "stämmer_ungefär"], "Stämmer"],
  ["retorik", ["retorik"], VERDICT_LABEL.retorik],
  ["retorisk", ["retorik"], VERDICT_LABEL.retorik],
];

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

export type Facet =
  | { type: "party"; value: string; label: string; token: string }
  | { type: "format"; value: Format; label: string; token: string }
  | { type: "verdict"; value: Verdict[]; label: string; token: string }
  | { type: "date"; value: string; label: string; token: string };

export interface ParsedQuery {
  facets: Facet[];
  terms: string[];
}

/** Lower case, å/ä → a, ö → o, é → e: "Åkesson" and "akesson" are the same word. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

const tokens = (s: string) => s.split(/[\s,;]+/).filter(Boolean);

export function parseQuery(q: string): ParsedQuery {
  const facets: Facet[] = [];
  const terms: string[] = [];
  const raw = tokens(q.slice(0, 300));
  for (let i = 0; i < raw.length; i++) {
    const tok = raw[i];
    const t = fold(tok).replace(/^[("'”]+|[)"'”.!?:]+$/g, "");
    if (!t) continue;

    // Party: the code in capitals ("S", "KD"), or the start of the party's name.
    const code = tok.replace(/[()]/g, "");
    // One-letter codes only in capitals, so "s" and "v" stay words; "sd", "kd" and "mp" in any case.
    if ((PARTY_CODES as readonly string[]).includes(code) || /^(sd|kd|mp)$/.test(t)) {
      facets.push({ type: "party", value: t.toUpperCase(), label: t.toUpperCase(), token: tok });
      continue;
    }
    const pw = t.length >= 5 ? PARTY_WORDS.find(([w]) => t.startsWith(w) || (w.startsWith(t) && t.length >= 6)) : undefined;
    if (pw) {
      facets.push({ type: "party", value: pw[1], label: pw[1], token: tok });
      continue;
    }

    const fw = FORMAT_WORDS.find(([w]) => t === w || t === `${w}er` || t === `${w}en` || t === `${w}ar` || t === `${w}n`);
    if (fw) {
      facets.push({ type: "format", value: fw[1], label: FORMAT_LABEL[fw[1]], token: tok });
      continue;
    }

    const vw = VERDICT_WORDS.find(([w]) => t === w || (t.startsWith(w) && t.length <= w.length + 2));
    if (vw) {
      facets.push({ type: "verdict", value: vw[1], label: vw[2], token: tok });
      continue;
    }

    // Dates: "2026-11-30", "2026-11", "2026", "november 2026", "nov 2026".
    if (/^20\d\d(-\d\d){0,2}$/.test(t)) {
      facets.push({ type: "date", value: t, label: t, token: tok });
      continue;
    }
    const m = t.length >= 3 ? MONTHS.findIndex((name) => name.startsWith(t)) : -1;
    if (m >= 0 && (t.length >= 4 || /^20\d\d$/.test(raw[i + 1] ?? ""))) {
      const year = /^20\d\d$/.test(raw[i + 1] ?? "") ? raw[++i] : null;
      const value = year ? `${year}-${String(m + 1).padStart(2, "0")}` : `-${String(m + 1).padStart(2, "0")}-`;
      facets.push({ type: "date", value, label: year ? `${MONTHS[m]} ${year}` : MONTHS[m], token: year ? `${tok} ${year}` : tok });
      continue;
    }
    terms.push(t);
  }
  return { facets, terms };
}

/** The query without one facet: the link behind a chip's remove button. */
export function withoutFacet(q: string, f: Facet): string {
  const parts = tokens(q);
  const drop = tokens(f.token);
  const at = parts.findIndex((_, i) => drop.every((d, j) => parts[i + j] === d));
  if (at >= 0) parts.splice(at, drop.length);
  return parts.join(" ");
}

// ---------- fuzzy matching ----------

/** Edit distance with transpositions (optimal string alignment), stopping early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = cur;
  }
  return prev[b.length];
}

const typos = (n: number) => (n >= 8 ? 2 : n >= 4 ? 1 : 0);

/** How well one query term matches one word of a text: 1 exact or prefix, less for a compound part or a typo, 0 not at all. */
export function termScore(term: string, word: string): number {
  if (word.startsWith(term)) return word.length === term.length ? 1 : 0.9;
  if (term.length >= 4 && word.includes(term)) return 0.6;
  const k = typos(term.length);
  if (k && word.length >= term.length - k) {
    // A typo in the whole word, or in the start of a longer word.
    const d = Math.min(editDistance(term, word, k), editDistance(term, word.slice(0, term.length), k));
    if (d <= k) return 0.7 - 0.15 * d;
  }
  return 0;
}

export const wordsOf = (s: string) => fold(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1);

/** One searchable thing, with its fields weighed: names and headings count more than body text. */
interface Doc<T> {
  item: T;
  fields: { words: string[]; weight: number }[];
}

function scoreDoc<T>(d: Doc<T>, terms: string[]): { score: number; matched: number } {
  let score = 0;
  let matched = 0;
  for (const t of terms) {
    let best = 0;
    for (const f of d.fields) for (const w of f.words) best = Math.max(best, termScore(t, w) * f.weight);
    if (best > 0) matched++;
    score += best;
  }
  return { score, matched };
}

/** Rank documents: those matching every term first; if none does, those matching most. */
function rank<T>(docs: Doc<T>[], terms: string[], limit: number): T[] {
  if (!terms.length) return docs.slice(0, limit).map((d) => d.item);
  const scored = docs.map((d) => ({ d, ...scoreDoc(d, terms) })).filter((x) => x.matched > 0);
  const all = scored.filter((x) => x.matched === terms.length);
  const pool = all.length ? all : scored;
  return pool
    .sort((a, b) => b.matched - a.matched || b.score - a.score)
    .slice(0, limit)
    .map((x) => x.d.item);
}

// ---------- the search ----------

export interface PersonHit {
  key: string;
  name: string;
  party: string;
  statements: number;
}
export interface TextHit {
  key: string;
  href: string;
  heading: string;
  who: string;
  party: string;
  format: string;
  date: string;
  statements: number;
}
export interface SearchResult {
  query: ParsedQuery;
  people: PersonHit[];
  texts: TextHit[];
  statements: RecordRow[];
  /** Statements matching before the limit. */
  total: number;
}

const formatOf = (r: RecordRow): Format => r.source?.kind ?? "riksdag";
const nameOf = (speaker: string) => speaker.replace(/\s*\([^)]*\)\s*$/, "");

function applyFacets(rows: RecordRow[], facets: Facet[]): RecordRow[] {
  const by = <K extends Facet["type"]>(type: K) => facets.filter((f) => f.type === type) as Extract<Facet, { type: K }>[];
  const parties = new Set(by("party").map((f) => f.value));
  const formats = new Set(by("format").map((f) => f.value));
  const verdicts = new Set(by("verdict").flatMap((f) => f.value));
  const dates = by("date").map((f) => f.value);
  return rows.filter(
    (r) =>
      (!parties.size || parties.has(r.party)) &&
      (!formats.size || formats.has(formatOf(r))) &&
      (!verdicts.size || (r.verdict !== null && verdicts.has(r.verdict))) &&
      (!dates.length || dates.some((d) => (d.startsWith("-") ? r.date.slice(4, 8) === d : r.date.startsWith(d)))),
  );
}

export function search(q: string, rows: RecordRow[], limit = 30): SearchResult {
  const query = parseQuery(q);
  const filtered = applyFacets(rows, query.facets).sort((a, b) => b.date.localeCompare(a.date) || b.runCreatedAt - a.runCreatedAt);
  const terms = query.terms;

  // People: by name only.
  const people = new Map<string, PersonHit>();
  for (const r of filtered) {
    if (!r.speaker) continue;
    const key = personKey(r.speaker);
    const p = people.get(key) ?? { key, name: nameOf(r.speaker), party: r.party, statements: 0 };
    p.statements++;
    people.set(key, p);
  }
  const peopleHits = terms.length ? rank([...people.values()].map((p) => ({ item: p, fields: [{ words: wordsOf(p.name), weight: 1 }] })), terms, 8).filter((p) => terms.every((t) => wordsOf(p.name).some((w) => termScore(t, w) >= 0.5))) : [];

  // Texts: a debate counts once.
  const texts = new Map<string, TextHit & { words: string[] }>();
  for (const r of filtered) {
    const debate = r.source?.debateId;
    const key = debate ?? r.evidence.claim.speechId;
    let t = texts.get(key);
    if (!t) {
      const format = formatOf(r);
      t = {
        key,
        href: debate ? `/debatt/${debate}` : `/texter?id=${encodeURIComponent(r.evidence.claim.speechId)}`,
        heading: r.heading,
        who: debate ? "" : nameOf(r.speaker),
        party: debate ? "" : r.party,
        format: `${FORMAT_LABEL[format]}${r.source?.outlet ? ` i ${r.source.outlet}` : ""}`,
        date: r.date,
        statements: 0,
        words: wordsOf(`${r.heading} ${r.source?.outlet ?? ""}`),
      };
      texts.set(key, t);
    }
    if (!debate) t.words.push(...wordsOf(r.speaker));
    t.statements++;
  }
  const textHits = rank(
    [...texts.values()].map((t) => ({ item: t, fields: [{ words: t.words, weight: 1 }] })),
    terms,
    terms.length ? 8 : 0,
  ).map(({ words: _, ...t }) => t);

  // Statements: quote, what was checked, who, where, and the reason.
  const docs: Doc<RecordRow>[] = filtered.map((r) => {
    const c = r.evidence.claim;
    return {
      item: r,
      fields: [
        { words: wordsOf(`${r.speaker} ${r.heading} ${r.source?.outlet ?? ""}`), weight: 1 },
        { words: wordsOf(`${c.quote} ${c.populationSv ?? ""} ${c.searchTermsSv?.join(" ") ?? ""} ${c.rhetoric ? TECHNIQUE_LABEL[c.rhetoric.technique].label : ""}`), weight: 1 },
        { words: wordsOf(r.evidence.comparison?.explanationSv ?? r.evidence.web?.summarySv ?? ""), weight: 0.5 },
      ],
    };
  });
  const ranked = rank(docs, terms, Number.MAX_SAFE_INTEGER);
  return { query, people: peopleHits, texts: textHits, statements: ranked.slice(0, limit), total: ranked.length };
}
