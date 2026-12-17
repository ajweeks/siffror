// Deterministic parsing of Swedish number phrases as they appear in speech transcripts:
// "8,7 procent", "drygt 1,2 miljoner", "var tredje", "nio av tio", "mellan 8 och 9 procent".
// The LLM extractor hands over the verbatim phrase; this file decides what number it states, in
// which unit, to which precision, and with which qualifier. Nothing here calls a model.

import type { Modifier, StatedValue, Unit } from "./types";

const ONES: Record<string, number> = {
  noll: 0, en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10,
  elva: 11, tolv: 12, tretton: 13, fjorton: 14, femton: 15, sexton: 16, sjutton: 17, arton: 18, nitton: 19,
};
const TENS: Record<string, number> = { tjugo: 20, trettio: 30, fyrtio: 40, femtio: 50, sextio: 60, sjuttio: 70, åttio: 80, nittio: 90 };

/** Multipliers, as word stems: "miljon", "miljoner", "miljonen" all match "miljon". */
const MULTIPLIERS: [RegExp, number][] = [
  [/^(tusen|tusental|tkr)$/, 1e3],
  [/^(miljon(er|en|erna)?|mkr|mnkr|milj\.?)$/, 1e6],
  [/^(miljard(er|en|erna)?|mdkr|mdr)$/, 1e9],
];

/** Unit words, as stems. "kronor" after a multiplier is still kronor. */
const UNITS: [RegExp, Unit][] = [
  [/^(procentenhet(er|en|erna)?|p\.?e\.?)$/, "procentenheter"],
  [/^(procent|%|proc\.?|procents)$/, "procent"],
  [/^promille$/, "promille"],
  [/^(kronor|kr|kronors|krona|sek)$/, "kronor"],
  [/^(gånger|ggr|faldig(t)?)$/, "gånger"],
  [
    /^(personer|människor|individer|invånare|stycken|st|barn|elever|ungdomar|vuxna|kvinnor|män|anställda|arbetslösa|sysselsatta|lägenheter|bostäder|hushåll|företag|jobb|arbetstillfällen|platser|fall|brott|döda|asylsökande|flyktingar|medborgare|pensionärer|studenter|läkare|sjuksköterskor|poliser|lärare|bilar|ton|hektar|kvadratmeter|kilometer|mil|km|timmar|dagar|veckor|år|månader)$/,
    "antal",
  ],
];

const MODIFIERS: [RegExp, Modifier][] = [
  [/^(cirka|ca|ca\.|c:a|ungefär|omkring|runt|kring|närmare|uppemot|i runda slängar|ungefärligen|så där)$/, "cirka"],
  [/^(drygt|strax över|lite över|något över|lite mer än|strax mer än|något mer än|knappa)$/, "drygt"],
  [/^(knappt|strax under|lite under|något under|lite mindre än|något mindre än|knappa)$/, "knappt"],
  [/^(nästan|nära|närapå|snart|uppåt)$/, "nästan"],
  [/^(över|mer än|fler än|mera än|högre än|mer|fler|översteg|överstiger|överstigit|överstiga|passerade|passerat)$/, "över"],
  [/^(under|mindre än|färre än|lägre än|färre|understeg|understiger|understigit)$/, "under"],
  [/^(minst|åtminstone|lägst)$/, "minst"],
  [/^(högst|max|maximalt|som mest)$/, "högst"],
];

/** Ordinal words as denominators: "var femte" is 1/5. */
const ORDINALS: Record<string, number> = {
  andra: 2, tredje: 3, fjärde: 4, femte: 5, sjätte: 6, sjunde: 7, åttonde: 8, nionde: 9, tionde: 10,
  elfte: 11, tolfte: 12, trettonde: 13, fjortonde: 14, femtonde: 15, sextonde: 16, sjuttonde: 17, artonde: 18, nittonde: 19,
  tjugonde: 20, trettionde: 30, fyrtionde: 40, femtionde: 50, hundrade: 100, tusende: 1000,
};
/** "en femtedel", "två tredjedelar": the fraction nouns, by denominator. */
const PART_NOUNS: Record<string, number> = {
  tredjedel: 3, fjärdedel: 4, femtedel: 5, sjättedel: 6, sjundedel: 7, åttondel: 8, niondel: 9, tiondel: 10,
  tolftedel: 12, femtondel: 15, tjugondel: 20, hundradel: 100, tusendel: 1000,
};
const ORD_RE = Object.keys(ORDINALS).join("|");
const PART_RE = Object.keys(PART_NOUNS).join("|");

/**
 * A share stated as a fraction, as a fraction of 1, and where in `text` the phrase starts (for
 * the qualifier before it). "var femte", "varje 5:e", "en av fem", "två femtedelar", "hälften",
 * "varannan", "tre fjärdedelar". `text` must already be normalized (normalizeSv).
 */
export function readFraction(text: string): { fraction: number; index: number } | null {
  let m = text.match(/\b(?:varannan|vartannat|hälften|halva)\b/);
  if (m && !/\bhalva\s+(miljon|miljard|tusen)/.test(text)) return { fraction: 1 / 2, index: m.index! };
  m = text.match(new RegExp(`\\b(?:var|vart|varje)\\s+(${ORD_RE}|\\d+:?[ea])(?![a-zåäö])`));
  if (m) {
    const n = /^\d/.test(m[1]) ? parseInt(m[1], 10) : ORDINALS[m[1]];
    if (n >= 2) return { fraction: 1 / n, index: m.index! };
  }
  m = text.match(new RegExp(`(?:^|\\s)(\\S+)\\s+(${PART_RE})(?:ar|en|arna)?(?![a-zåäö])`));
  if (m) {
    const k = m[1] === "en" || m[1] === "ett" ? 1 : wordOrNumeral(m[1]);
    const n = PART_NOUNS[m[2]];
    if (k !== null && k > 0 && k <= n) return { fraction: k / n, index: m.index! + (m[0].length - m[0].trimStart().length) };
  }
  m = text.match(/\ben kvart\b/);
  if (m && !/\bkvarts?\s+(miljon|miljard|tusen)/.test(text)) return { fraction: 1 / 4, index: m.index! };
  // "nio av tio", "sju av tio svenskar", "tre av fyra", "1 av 5".
  m = text.match(/(?:^|\s)(\S+) av (\S+)/);
  if (m) {
    const a = wordOrNumeral(m[1]);
    const b = wordOrNumeral(m[2]);
    if (a !== null && b !== null && b > 0 && a <= b && b <= 1000) return { fraction: a / b, index: m.index! + (m[0].length - m[0].trimStart().length) };
  }
  return null;
}

const ORDINAL_OF: Record<number, string> = Object.fromEntries(Object.entries(ORDINALS).map(([w, n]) => [n, w]));
const CARDINAL_OF: Record<number, string> = { 1: "en", 2: "två", 3: "tre", 4: "fyra", 5: "fem", 6: "sex", 7: "sju", 8: "åtta", 9: "nio", 10: "tio" };

/**
 * A percentage as the fraction a Swedish speaker would say: 20 → "var femte", 50 → "hälften",
 * 75 → "tre av fyra", 15 → "ungefär var sjunde". The reverse of readFraction, for showing a
 * computed share next to a speaker's "var femte". Null outside 0–100 % or when no simple fraction
 * is within 10 % (relative) and 3 percentage points of the value. Only for display; verdicts never use it.
 */
export function fractionSv(percent: number): string | null {
  if (!(percent > 0 && percent < 100)) return null;
  const p = percent / 100;
  const options: { f: number; text: string }[] = [{ f: 1 / 2, text: "hälften" }];
  for (let n = 3; n <= 20; n++) if (ORDINAL_OF[n]) options.push({ f: 1 / n, text: `var ${ORDINAL_OF[n]}` });
  for (const n of [3, 4, 5, 10]) for (let k = 2; k < n; k++) if (gcd(k, n) === 1) options.push({ f: k / n, text: `${CARDINAL_OF[k]} av ${CARDINAL_OF[n]}` });
  let best: { f: number; text: string; rel: number } | null = null;
  for (const o of options) {
    const rel = Math.abs(p - o.f) / o.f;
    if (!best || rel < best.rel) best = { ...o, rel };
  }
  // Within 10 % of the fraction and 3 percentage points: 99 % is not "ungefär nio av tio".
  if (!best || best.rel > 0.1 || Math.abs(p - best.f) > 0.03) return null;
  return best.rel <= 0.01 ? best.text : `ungefär ${best.text}`;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** The stated value for a reader: "var femte (20 procent)" for a fraction, else as formatSv. */
export function formatStatedSv(stated: StatedValue, maxDecimals = 2): string {
  const n = formatSv(stated.value, stated.unit, maxDecimals);
  if (stated.unit !== "procent") return n;
  return readFraction(normalizeSv(stated.text)) ? `${stated.text} (${n})` : n;
}

/** Collapse all whitespace variants (NBSP, narrow NBSP, thin space) and lower-case. */
export function normalizeSv(text: string): string {
  return text
    .replace(/[    ]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Parse a bare numeral: "8,7", "1 200 000", "1.200.000", "12.5" (tolerated), "3". */
function parseNumeral(tok: string): { value: number; decimals: number } | null {
  let s = tok.replace(/ /g, "");
  // Dots as thousands separators ("1.200.000") vs. a decimal point ("12.5", rare but seen).
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  else if (/^\d+\.\d+$/.test(s)) s = s.replace(".", ",");
  if (!/^\d+(,\d+)?$/.test(s)) return null;
  const [int, frac = ""] = s.split(",");
  return { value: Number(int) + (frac ? Number(frac) / 10 ** frac.length : 0), decimals: frac.length };
}

/** Parse number words: "tjugofem", "tvåhundra", "ett och ett halvt", "en halv", "halvannan", "femtiotvå". */
function parseWords(words: string[]): { value: number; decimals: number; consumed: number } | null {
  let i = 0;
  const text = words.join(" ");
  // Special forms first.
  if (/^(en|ett) halv(t)?$/.test(words.slice(0, 2).join(" "))) return { value: 0.5, decimals: 1, consumed: 2 };
  if (words[0] === "halvannan" || words[0] === "halvannat") return { value: 1.5, decimals: 1, consumed: 1 };
  const m = text.match(/^(\S+) och (en|ett) halv(t)?/);
  if (m) {
    const base = parseWords([m[1]]);
    if (base) return { value: base.value + 0.5, decimals: 1, consumed: 4 };
  }
  let w = words[i];
  if (!w) return null;
  // One token can be a compound: "tvåhundrafemtio", "femtiotvå", "etthundra".
  let total = 0;
  let current = 0;
  let matched = false;
  const tokens: string[] = [];
  // Split compound words greedily on known stems.
  let rest = w;
  while (rest.length) {
    let found = false;
    for (const key of [...Object.keys(TENS), ...Object.keys(ONES), "hundra", "tusen"].sort((a, b) => b.length - a.length)) {
      if (rest.startsWith(key)) {
        tokens.push(key);
        rest = rest.slice(key.length);
        found = true;
        break;
      }
    }
    if (!found) break;
  }
  if (rest.length || !tokens.length) return null;
  for (const t of tokens) {
    if (t in ONES) {
      current += ONES[t];
      matched = true;
    } else if (t in TENS) {
      current += TENS[t];
      matched = true;
    } else if (t === "hundra") {
      current = (current || 1) * 100;
      matched = true;
    } else if (t === "tusen") {
      total += (current || 1) * 1000;
      current = 0;
      matched = true;
    }
  }
  if (!matched) return null;
  total += current;
  i = 1;
  // "tre hundra", "två tusen" written apart.
  while (words[i] === "hundra" || words[i] === "tusen") {
    total = words[i] === "hundra" ? total * 100 : total * 1000;
    i++;
  }
  return { value: total, decimals: 0, consumed: i };
}

/** Decimal exponent of the last significant digit a speaker stated (see StatedValue.precisionExp). */
export function precisionExponent(value: number, decimals: number, unit: Unit): number {
  if (unit === "procent" || unit === "procentenheter" || unit === "promille" || unit === "gånger" || unit === "index") return 0 - decimals || 0;
  const abs = Math.abs(value);
  if (abs < 100) return 0 - decimals || 0;
  const magnitude = Math.floor(Math.log10(abs));
  // Last non-zero digit, looking at up to 6 decimals.
  let exp = -decimals;
  const scaled = Math.round(abs * 10 ** 6);
  let e = -6;
  while (e < magnitude && scaled % 10 ** (e + 7) === 0) e++;
  exp = Math.max(exp, e);
  // Assume at least two significant figures were meant.
  return Math.min(exp, magnitude - 1);
}

export interface ParseOptions {
  /** Unit to assume when the phrase has none ("8,7" in a sentence about unemployment rates). */
  defaultUnit?: Unit;
  /** The words just before the phrase in the sentence, for a qualifier the phrase itself lacks ("översteg 70 000"). */
  before?: string;
}

/**
 * Parse one number phrase. Returns null when no number can be read from it. Phrases with two
 * numbers are read as a range ("mellan 8 och 9 procent", "8-9 procent", "8 till 9 procent").
 */
export function parseSwedishNumber(raw: string, opts: ParseOptions = {}): StatedValue | null {
  const text = normalizeSv(raw).replace(/[!?;:()"'»«]/g, "").replace(/[.,]$/, "");
  if (!text) return null;

  // "en halv miljon", "halva miljonen", "en kvarts miljard": a fraction of a multiplier, not the share "hälften".
  const halfM = text.match(/\b(?:en |ett )?(halv(?:a|t)?|kvarts|tredjedels|fjärdedels)\s+(miljon\w*|miljard\w*|tusen)/);
  if (halfM) {
    const frac = halfM[1].startsWith("halv") ? 0.5 : halfM[1] === "kvarts" || halfM[1] === "fjärdedels" ? 0.25 : 1 / 3;
    const mult = frac * (multiplierOf(halfM[2]) ?? 1);
    const after = text.slice(text.indexOf(halfM[0]) + halfM[0].length).trim().split(" ")[0] ?? "";
    const unit = unitOf(after) ?? opts.defaultUnit ?? "antal";
    return { value: mult, unit, precisionExp: Math.log10(mult) - 1, modifier: modifierIn(text.slice(0, text.indexOf(halfM[0]))), text: raw.trim() };
  }
  // "fördubblats" / "tredubblats" / "halverats".
  const dbl = text.match(/\b(för|två|tre|fyr|fem|tio)dubbl|\bhalverat?s?\b|\bhalverade?s?\b|\bdubbelt\b|\b(två|tre|fyra|fem|sex|sju|åtta|nio|tio|\d+(?:,\d+)?) gånger (så|fler|mer|högre|större|vanligare)|\bhälften så(?![a-zåäö])/);
  if (dbl) {
    const m = dbl[0];
    const factor = /halver|hälften/.test(m)
      ? 0.5
      : /dubbelt|fördubbl|tvådubbl/.test(m)
        ? 2
        : /tredubbl/.test(m)
          ? 3
          : /fyrdubbl/.test(m)
            ? 4
            : /femdubbl/.test(m)
              ? 5
              : /tiodubbl/.test(m)
                ? 10
                : (wordOrNumeral(dbl[2] ?? "") ?? 0);
    if (factor) return { value: factor, unit: "gånger", precisionExp: 0, modifier: modifierIn(text), text: raw.trim() };
  }

  // Fractions: a share in percent. The qualifier is what precedes the fraction ("nästan var femte").
  const frac = readFraction(text);
  if (frac) {
    let modifier = modifierIn(text.slice(0, frac.index));
    if (modifier === "exakt" && opts.before) modifier = modifierIn(normalizeSv(opts.before).split(" ").slice(-3).join(" "));
    return { value: Math.round(frac.fraction * 1000) / 10, unit: "procent", precisionExp: 0, modifier, text: raw.trim() };
  }
  // Ordinals for rank claims: "tredje högsta", "näst högst" (= 2), "femte lägsta".
  const ORD: Record<string, number> = { första: 1, högst: 1, lägst: 1, näst: 2, andra: 2, tredje: 3, fjärde: 4, femte: 5, sjätte: 6, sjunde: 7, åttonde: 8, nionde: 9, tionde: 10 };
  const ordM = text.match(/\b(första|näst|andra|tredje|fjärde|femte|sjätte|sjunde|åttonde|nionde|tionde|\d+:?[ea])\b(?=.*\b(högst|lägst|störst|minst|bäst|sämst|flest|färst)\w*)|(?:^|\bden |\bdet )(högst|lägst|störst)a?\b/);
  if (ordM) {
    const w = ordM[1] ?? ordM[3];
    const n = /^\d/.test(w) ? parseInt(w, 10) : ORD[w];
    if (n) return { value: n, unit: "annan", precisionExp: 0, modifier: "exakt", text: raw.trim() };
  }
  const first = readNumber(text, 0, opts);
  if (!first) return null;
  // A range: "mellan 8 och 9 procent", "8-9 procent", "8 till 9 procent".
  const afterFirst = text.slice(first.end).trim();
  const rangeM = afterFirst.match(/^(?:-|till|och)\s*/);
  if (rangeM) {
    const second = readNumber(text, first.end + afterFirst.indexOf(rangeM[0]) + rangeM[0].length, opts);
    if (second && (first.unit === null || second.unit === null || first.unit === second.unit)) {
      const unit = second.unit ?? first.unit ?? opts.defaultUnit ?? "annan";
      // Multipliers given once at the end ("8 till 9 miljoner") apply to both.
      const lo = first.multiplier === 1 && second.multiplier !== 1 ? first.base * second.multiplier : first.value;
      const hi = second.value;
      if (lo <= hi) {
        const mid = (lo + hi) / 2;
        return {
          value: mid,
          unit,
          precisionExp: precisionExponent(hi, Math.max(first.decimals, second.decimals), unit),
          modifier: "cirka",
          range: [lo, hi],
          text: raw.trim(),
        };
      }
    }
  }
  const unit = first.unit ?? opts.defaultUnit ?? (first.nounAfter ? "antal" : "annan");
  const wordForm = first.words && first.multiplier !== 1 && first.base < 10 && first.decimals === 0;
  let modifier = modifierIn(text.slice(0, first.start));
  if (modifier === "exakt" && opts.before) modifier = modifierIn(normalizeSv(opts.before).split(" ").slice(-3).join(" "));
  return {
    value: first.value,
    unit,
    precisionExp: wordForm ? Math.log10(Math.abs(first.value)) - 1 : precisionExponent(first.value, first.decimals, unit),
    modifier,
    text: raw.trim(),
  };
}

function wordOrNumeral(tok: string): number | null {
  const n = parseNumeral(tok);
  if (n) return n.value;
  const w = parseWords([tok]);
  return w ? w.value : null;
}

/** The qualifier that precedes the number, if any; "exakt" otherwise. */
function modifierIn(prefix: string): Modifier {
  const p = prefix.trim();
  // Multi-word modifiers first, then single words, matching the end of the prefix.
  for (const [re, mod] of MODIFIERS) {
    const words = p.split(" ");
    for (let n = Math.min(3, words.length); n >= 1; n--) {
      if (re.test(words.slice(-n).join(" "))) return mod;
    }
  }
  return "exakt";
}

interface ReadNumber {
  /** A plain word followed the number (and no unit did), so it probably counts things. */
  nounAfter: boolean;
  /** The number was written in words ("två", "en"), not digits. */
  words: boolean;
  value: number;
  base: number;
  multiplier: number;
  decimals: number;
  unit: Unit | null;
  start: number;
  end: number;
}

/** Read the first number at or after `from`: numeral or words, then optional multiplier and unit. */
function readNumber(text: string, from: number, opts: ParseOptions): ReadNumber | null {
  const tail = text.slice(from);
  // Numerals with spaced thousands: "1 200 000", "8,7", "12", "1.5".
  const numRe = /\d{1,3}(?: \d{3})+(?:,\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g;
  let m: RegExpExecArray | null;
  let start = -1;
  let base: { value: number; decimals: number } | null = null;
  let end = -1;
  let words_ = false;
  const words = tail.split(" ");
  // Try words first if the tail starts with a number word before any numeral.
  let offset = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/\d/.test(w)) break;
    const parsed = parseWords(words.slice(i));
    if (parsed) {
      // "en" alone is usually an article ("en miljon" is fine; "en arbetslöshet" is not): require a multiplier/unit after it.
      const next = words[i + parsed.consumed] ?? "";
      if ((w === "en" || w === "ett") && parsed.consumed === 1 && !isMultiplier(next) && !unitOf(next)) {
        offset += w.length + 1;
        continue;
      }
      start = from + offset;
      base = { value: parsed.value, decimals: parsed.decimals };
      end = start + words.slice(i, i + parsed.consumed).join(" ").length;
      words_ = true;
      break;
    }
    offset += w.length + 1;
  }
  if (!base) {
    numRe.lastIndex = 0;
    while ((m = numRe.exec(tail))) {
      const parsed = parseNumeral(m[0]);
      // Years and dates ("2024", "den 1 januari") aren't the figure; skip 4-digit numbers that look like years unless followed by a unit.
      if (!parsed) continue;
      const after = tail.slice(m.index + m[0].length).trim().split(" ")[0] ?? "";
      if (/^(19|20)\d\d$/.test(m[0]) && !unitOf(after) && !isMultiplier(after)) continue;
      start = from + m.index;
      base = parsed;
      end = start + m[0].length;
      break;
    }
  }
  if (!base || start < 0) return null;

  let multiplier = 1;
  let unit: Unit | null = null;
  // "75 öre" is 0,75 kronor: öre is kronor scaled by a hundredth.
  let ore = 1;
  let decimals = base.decimals;
  let rest = text.slice(end).trim();
  let cursor = end;
  const take = (n: number) => {
    const idx = text.indexOf(rest.split(" ").slice(0, n).join(" "), cursor);
    cursor = idx + rest.split(" ").slice(0, n).join(" ").length;
    rest = rest.split(" ").slice(n).join(" ");
  };
  for (let guard = 0; guard < 4 && rest; guard++) {
    // "öre/kWh", "kr/mån": the unit before a "per" slash.
    const w = rest.split(" ")[0].replace(/^([a-zåäö%]+)\/.*$/, "$1");
    const mult = multiplierOf(w);
    if (mult && multiplier === 1) {
      multiplier = mult;
      take(1);
      continue;
    }
    if (/^(öre|öres)$/.test(w) && !unit) {
      unit = "kronor";
      ore = 0.01;
      take(1);
      continue;
    }
    const u = unitOf(w);
    if (u && !unit) {
      unit = u;
      take(1);
      continue;
    }
    if (unit) break;
    // "miljoner kronor", "procent av": one filler word is allowed between multiplier and unit.
    if (/^(svenska|nya|fler|färre|mer|mindre|extra)$/.test(w)) {
      take(1);
      continue;
    }
    break;
  }
  // "mkr", "mdkr", "tkr" carry the unit.
  const mw = text.slice(end, cursor);
  if (/\b(mkr|mnkr|mdkr|mdr|tkr)\b/.test(mw) && !unit) unit = "kronor";
  const value = base.value * multiplier * ore;
  if (multiplier !== 1) decimals = base.decimals;
  const nextWord = rest.split(" ")[0] ?? "";
  const nounAfter = !unit && /^[a-zåäö]{4,}$/.test(nextWord) && !/^(procent|och|till|av|som|är|var|har|men|eller|för|med|under|över|sedan|fler|färre|mer|mindre)$/.test(nextWord);
  return { nounAfter, words: words_, value, base: base.value, multiplier, decimals: Math.max(0, (multiplier === 1 ? decimals : decimals - Math.log10(multiplier)) + Math.log10(1 / ore)), unit, start, end: cursor };
}

const isMultiplier = (w: string) => MULTIPLIERS.some(([re]) => re.test(w));
const multiplierOf = (w: string) => MULTIPLIERS.find(([re]) => re.test(w))?.[1] ?? null;
const unitOf = (w: string): Unit | null => UNITS.find(([re]) => re.test(w))?.[1] ?? null;

/** Format a value the way a Swedish reader expects: "8,7 procent", "1 200 000", "12,3 miljarder kronor". */
export function formatSv(value: number, unit: Unit, maxDecimals = 1): string {
  const abs = Math.abs(value);
  const fmt = (v: number, d: number) =>
    v.toLocaleString("sv-SE", { minimumFractionDigits: 0, maximumFractionDigits: d }).replace(/ /g, " ");
  if (unit === "procent") return `${fmt(value, Math.max(maxDecimals, 1))} procent`;
  if (unit === "procentenheter") return `${fmt(value, Math.max(maxDecimals, 1))} procentenheter`;
  if (unit === "promille") return `${fmt(value, 1)} promille`;
  if (unit === "gånger") return `${fmt(value, 2)} gånger`;
  if (unit === "index") return fmt(value, 1);
  if (unit === "kronor" && abs > 0 && abs < 1) return `${fmt(value * 100, Math.max(0, maxDecimals - 2))} öre`;
  const suffix = unit === "kronor" ? " kronor" : "";
  if (abs >= 1e9) return `${fmt(value / 1e9, 1)} miljarder${suffix}`;
  if (abs >= 1e6) return `${fmt(value / 1e6, 1)} miljoner${suffix}`;
  return `${fmt(value, abs < 100 ? maxDecimals : 0)}${suffix}`;
}
