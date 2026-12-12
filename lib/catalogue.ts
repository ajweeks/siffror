// A local index of SCB's table catalogue. SCB's own search ranks poorly for claim text, so the
// pipeline searches labels, variable names and subject paths itself (BM25 over lightly stemmed
// Swedish tokens) and lets the planner choose among the top candidates.

import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";
import { ALL_SOURCE_IDS, listTablesOf, loadAdapters, metadataOf, parseTableId, type JsonStat, type TableSummary } from "./stats";
import type { CandidateTable } from "./types";

type ScbOptions = { refresh?: boolean; version?: string };

export const CATALOGUE_DIR = path.join(dataDir(), "catalogue");
export const CATALOGUE_FILE = path.join(CATALOGUE_DIR, "tables.json");
/** Value labels per table (content variables and small dimensions), built from cached metadata. */
export const VALUES_FILE = path.join(CATALOGUE_DIR, "values.json");

export interface Catalogue {
  retrievedAt: string;
  tables: TableSummary[];
}

/**
 * Download the table lists of `sources` (default: every structured source) and save the
 * catalogue with its retrieval time. Tables of sources not rebuilt are kept from the file.
 */
export async function buildCatalogue(opts: ScbOptions & { sources?: string[] } = {}): Promise<Catalogue> {
  loadAdapters();
  const ids = opts.sources ?? ALL_SOURCE_IDS;
  const kept = fs.existsSync(CATALOGUE_FILE) ? loadCatalogue().tables.filter((t) => !ids.includes(t.source)) : [];
  const fresh: TableSummary[] = [];
  for (const id of ids) {
    try {
      const list = await listTablesOf(id, { refresh: opts.refresh });
      console.log(`${id}: ${list.length} tables`);
      fresh.push(...list);
    } catch (err) {
      console.error(`${id}: catalogue failed:`, err instanceof Error ? err.message : err);
    }
  }
  const retrievedAt = new Date().toISOString();
  const tables = [...kept, ...fresh];
  fs.mkdirSync(CATALOGUE_DIR, { recursive: true });
  const cat: Catalogue = { retrievedAt, tables };
  // One table per line: compact, and readable in a diff when the catalogue is refreshed.
  fs.writeFileSync(CATALOGUE_FILE, `{"retrievedAt":${JSON.stringify(retrievedAt)},"tables":[\n${tables.map((t) => JSON.stringify(t)).join(",\n")}\n]}\n`);
  loaded = null;
  return cat;
}

let loaded: Catalogue | null = null;

export function loadCatalogue(): Catalogue {
  if (loaded) return loaded;
  if (!fs.existsSync(CATALOGUE_FILE)) throw new Error(`No catalogue at ${CATALOGUE_FILE}. Run: npm run catalogue`);
  loaded = JSON.parse(fs.readFileSync(CATALOGUE_FILE, "utf8")) as Catalogue;
  // Catalogues written before sources were namespaced hold bare SCB ids.
  for (const t of loaded.tables) {
    if (!t.source) t.source = "scb";
    if (!t.id.includes(":")) t.id = `${t.source}:${t.id}`;
  }
  return loaded;
}

const byId = new Map<string, TableSummary>();

export function getTable(id: string): TableSummary | undefined {
  const cat = loadCatalogue();
  if (byId.size !== cat.tables.length) {
    byId.clear();
    for (const t of cat.tables) byId.set(t.id, t);
  }
  const { source, table } = parseTableId(id);
  return byId.get(`${source}:${table}`);
}

/** A Kolada table's title as a reader should see it: without "(Kolada N15424)" and doubled spaces. */
export const koladaTitle = (label: string) => label.replace(/\s*\(Kolada \w+\)\s*$/, "").replace(/\s+/g, " ").trim();

/**
 * Kolada key figures that are the same measure counted another way: the title differs in one
 * part after the first ("…yrkesprogram, hemkommun, andel (%)" against "…, lägeskommun, …" or
 * "…, kommunala skolor, …"). The first part names the measure itself, so it must match.
 */
export function variantTables(id: string, limit = 4): TableSummary[] {
  const t = getTable(id);
  if (!t || t.source !== "kolada") return [];
  const parts = (label: string) => koladaTitle(label).split(",").map((s) => s.trim().toLowerCase());
  const mine = parts(t.label);
  return loadCatalogue()
    .tables.filter((o) => {
      if (o.source !== "kolada" || o.id === t.id || o.discontinued) return false;
      const theirs = parts(o.label);
      if (theirs.length !== mine.length || theirs[0] !== mine[0]) return false;
      return theirs.filter((p, i) => p !== mine[i]).length === 1;
    })
    .slice(0, limit);
}

/** Metadata for a table, versioned by the catalogue's `updated` stamp so refreshed tables refetch. */
export async function metadataFor(id: string, opts: ScbOptions = {}): Promise<JsonStat> {
  loadAdapters();
  const t = getTable(id);
  return metadataOf(t?.id ?? id, { version: t?.updated ?? "", ...opts });
}

// ---------- tokenisation ----------

const STOP = new Set([
  "och", "i", "av", "för", "efter", "per", "samt", "med", "till", "från", "på", "som", "en", "ett", "det", "den", "är",
  "the", "of", "by", "and", "a", "an", "at", "in", "to", "vid", "under", "om", "över", "mot", "samt", "antal", "typ",
]);

const SUFFIXES = ["heterna", "heten", "arna", "erna", "orna", "ningarna", "ningar", "ningen", "ning", "ande", "ende", "ade", "are", "ar", "er", "or", "en", "et", "es", "a", "e", "s"];

/** A light Swedish stemmer: strips common inflection endings from words of 5+ letters. */
export function stem(word: string): string {
  if (word.length < 5 || /\d/.test(word)) return word;
  for (const suf of SUFFIXES) {
    if (word.endsWith(suf) && word.length - suf.length >= 4) return word.slice(0, -suf.length);
  }
  return word;
}

/** Terms whose SCB vocabulary differs from everyday Swedish. Expansions are added to the query. */
const SYNONYMS: Record<string, string> = {
  ungdomsarbetslöshet: "arbetslösa arbetslöshet 15-24 år ungdomar",
  ungdomsarbetslösheten: "arbetslösa arbetslöshet 15-24 år ungdomar",
  ungdomar: "15-24 år",
  unga: "15-24 år",
  arbetslöshet: "arbetslösa arbetslöshetstal AKU",
  arbetslösheten: "arbetslösa arbetslöshetstal AKU",
  arbetslösa: "arbetslöshet AKU",
  sysselsättning: "sysselsatta sysselsättningsgrad AKU",
  sysselsättningsgrad: "sysselsatta AKU",
  sysselsatta: "sysselsättning AKU",
  inflation: "KPI konsumentprisindex KPIF inflationstakt",
  inflationen: "KPI konsumentprisindex KPIF inflationstakt",
  inflationstakt: "KPI årsförändring konsumentprisindex",
  inflationstakten: "KPI årsförändring konsumentprisindex",
  prisökningar: "KPI konsumentprisindex årsförändring",
  prisökningarna: "KPI konsumentprisindex årsförändring",
  kpi: "konsumentprisindex",
  kpif: "konsumentprisindex fast ränta",
  matpriser: "KPI livsmedel konsumentprisindex",
  matpriserna: "KPI livsmedel konsumentprisindex",
  invandring: "invandringar invandrare",
  invandringen: "invandringar invandrare",
  invandrare: "invandringar utrikes födda",
  utvandring: "utvandringar utvandrare",
  nettoinvandring: "invandringar utvandringar nettomigration",
  befolkning: "folkmängd befolkningen",
  befolkningen: "folkmängd befolkning",
  folkmängd: "befolkning folkmängden",
  invånare: "folkmängd befolkning",
  födda: "levande födda",
  barnafödande: "levande födda fruktsamhet",
  fruktsamhet: "summerad fruktsamhet",
  asylsökande: "asyl invandringar",
  medborgarskap: "medborgarskapsbyten",
  bnp: "bruttonationalprodukt",
  tillväxt: "BNP bruttonationalprodukt",
  löner: "lön lönestruktur genomsnittlig månadslön",
  lön: "lönestruktur genomsnittlig månadslön",
  reallöner: "lön real",
  reallön: "lön real",
  långtidsarbetslösa: "arbetslösa arbetslöshetstid",
  långtidsarbetslöshet: "arbetslösa arbetslöshetstid",
  utrikes: "utrikes födda",
  inrikes: "inrikes födda",
  priser: "prisindex KPI",
  elpriser: "el priser",
  hyror: "hyra hyreslägenheter",
  bostäder: "bostadsbestånd nybyggnad lägenheter",
  bostadsbyggande: "nybyggnad lägenheter påbörjade",
  pensionärer: "pension 65 år",
  utbildning: "utbildningsnivå",
  gymnasiet: "gymnasieskolan",
  fattigdom: "låg ekonomisk standard inkomst",
  inkomster: "inkomst disponibel",
  inkomst: "disponibel inkomst",
};

export function tokenize(text: string, expand = false): string[] {
  const base = text
    .toLowerCase()
    .replace(/[  ]/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9åäöé\-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const raw of base) {
    const w = raw.replace(/^-+|-+$/g, "");
    if (!w || STOP.has(w)) continue;
    out.push(stem(w));
    // "15-74" also as "15" and "74", so "15 till 74 år" matches.
    if (w.includes("-") && /\d/.test(w)) for (const part of w.split("-")) if (part) out.push(part);
    if (expand && SYNONYMS[w]) for (const s of SYNONYMS[w].toLowerCase().split(/\s+/)) out.push(stem(s));
  }
  return out;
}

// ---------- BM25 index ----------

interface Doc {
  id: string;
  tf: Map<string, number>;
  len: number;
}

interface Index {
  docs: Doc[];
  df: Map<string, number>;
  avgLen: number;
}

let index: Index | null = null;

let values: Record<string, string[]> | null | undefined;

/** Value labels per table, if the values index has been built. */
export function loadValues(): Record<string, string[]> {
  if (values === undefined) values = fs.existsSync(VALUES_FILE) ? (JSON.parse(fs.readFileSync(VALUES_FILE, "utf8")) as Record<string, string[]>) : null;
  return values ?? {};
}

function docText(t: TableSummary): string[] {
  // The label matters most; variable names, value labels and the subject path add context.
  const label = tokenize(t.label);
  const vars = tokenize(t.variableNames.join(" "));
  const pathTokens = tokenize(t.path.map((p) => p.label).join(" "));
  const vals = tokenize((loadValues()[t.id] ?? loadValues()[parseTableId(t.id).table] ?? []).join(" "));
  return [...label, ...label, ...label, ...vars, ...vars, ...pathTokens, ...tokenize(t.description), ...vals];
}

/**
 * Build the values index from metadata already in the cache (tables whose metadata isn't cached
 * are skipped unless `fetch` is set). Value labels of the content variable and of dimensions
 * with at most 60 values are kept; regions and time are not.
 */
export async function buildValuesIndex(subjectsOrSources: string[], fetchMissing = false): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = fs.existsSync(VALUES_FILE) ? (JSON.parse(fs.readFileSync(VALUES_FILE, "utf8")) as Record<string, string[]>) : {};
  for (const t of loadCatalogue().tables) {
    if (!subjectsOrSources.includes(t.subjectCode) && !subjectsOrSources.includes(t.source)) continue;
    let ds: JsonStat;
    try {
      ds = await metadataFor(t.id, fetchMissing ? {} : { refresh: false });
    } catch {
      continue;
    }
    const timeDim = ds.role?.time?.[0] ?? "Tid";
    const labels: string[] = [];
    for (const [code, dim] of Object.entries(ds.dimension)) {
      if (code === timeDim) continue;
      const all = Object.values(dim.category.label);
      if (all.length > 60 || /region|kommun|län/i.test(dim.label)) continue;
      labels.push(...all);
      if (dim.category.unit) labels.push(...Object.values(dim.category.unit).map((u) => u.base));
    }
    out[t.id] = [...new Set(labels)];
  }
  fs.mkdirSync(CATALOGUE_DIR, { recursive: true });
  fs.writeFileSync(VALUES_FILE, JSON.stringify(out));
  values = out;
  index = null;
  return out;
}

function buildIndex(): Index {
  const docs: Doc[] = [];
  const df = new Map<string, number>();
  let totalLen = 0;
  for (const t of loadCatalogue().tables) {
    const tokens = docText(t);
    const tf = new Map<string, number>();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    for (const tok of tf.keys()) df.set(tok, (df.get(tok) ?? 0) + 1);
    docs.push({ id: t.id, tf, len: tokens.length });
    totalLen += tokens.length;
  }
  return { docs, df, avgLen: totalLen / Math.max(1, docs.length) };
}

export interface SearchOptions {
  /** "Monthly" | "Quarterly" | "Annual": the granularity the claim's period implies. */
  timeUnit?: string;
  /** The claim's year; tables that stop before it are down-weighted. */
  year?: number;
  /** For a change or comparison, the earlier period's year; tables that start after it can't hold it. */
  fromYear?: number;
  /** Only these subject codes (e.g. ["AM", "BE", "PR"]). */
  subjects?: string[];
  /** Only these sources (ids from sources.ts); default all. */
  sources?: string[];
  /**
   * Whether the claim is about a municipality, region or county, which lets Kolada lead. Give it
   * from who the figure covers: search terms in SCB's words ("folkmängd efter region") would
   * otherwise make a national claim look local. Default: judged from the query.
   */
  local?: boolean;
  limit?: number;
}

const K1 = 1.2;
const B = 0.75;

/** Rank tables for a query. Returns at most `limit` candidates with scores. */
export function searchTables(query: string, opts: SearchOptions = {}): CandidateTable[] {
  index ??= buildIndex();
  const { docs, df, avgLen } = index;
  const N = docs.length;
  const qTokens = [...new Set(tokenize(query, true))];
  const byId = new Map(loadCatalogue().tables.map((t) => [t.id, t]));
  const local = opts.local ?? isLocal(query);
  // Kolada repeats many national figures; it leads only when the claim is about a municipality or region.
  const sourceWeight = (t: TableSummary) => (t.source === "scb" ? 1 : t.source === "kolada" ? (local ? 1.2 : 0.5) : 0.9);
  const scored: CandidateTable[] = [];
  for (const d of docs) {
    let score = 0;
    for (const q of qTokens) {
      const f = d.tf.get(q);
      if (!f) continue;
      const n = df.get(q) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avgLen)));
    }
    if (score <= 0) continue;
    const t = byId.get(d.id)!;
    if (opts.subjects && !opts.subjects.includes(t.subjectCode)) continue;
    if (opts.sources && !opts.sources.includes(t.source)) continue;
    score *= boost(t, opts, query) * sourceWeight(t);
    scored.push({ id: t.id, source: t.source, label: t.label, score: Math.round(score * 1000) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, opts.limit ?? 15);
}

let places: RegExp | null | undefined;
/** Whether a claim is about a municipality, region or county (by word, or by a place name Kolada lists). */
export function isLocal(query: string): boolean {
  if (/\b(kommun\w*|region\w*|län|landsting\w*)\b/i.test(query)) return true;
  if (places === undefined) {
    const file = path.join(CATALOGUE_DIR, "kolada-places.json");
    const names = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as string[]) : [];
    const bare = names.map((n) => n.replace(/^Region /, "")).filter((n) => n.length > 2);
    places = bare.length ? new RegExp(`(^|[^\\p{L}])(${bare.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})s?($|[^\\p{L}])`, "u") : null;
  }
  return !!places && places.test(query);
}

/** Period-based adjustments: coverage of the claim's year, matching granularity, and stale or projected tables. */
function boost(t: TableSummary, opts: SearchOptions, query: string): number {
  let m = 1;
  const label = t.label.toLowerCase();
  if (/tidigare definition|uppdateras ej|upphört|gammal/.test(label) || t.discontinued) m *= 0.4;
  const thisYear = new Date().getFullYear();
  const firstYear = Number(t.firstPeriod.slice(0, 4));
  const lastYear = Number(t.lastPeriod.slice(0, 4));
  // Projections run decades into the future; a speaker citing a figure almost never means them.
  if ((/framskrivning|prognos|alternativa antaganden/.test(label) || (Number.isFinite(lastYear) && lastYear > thisYear + 1)) && !/framskrivning|prognos/i.test(query)) m *= 0.3;
  if (Number.isFinite(firstYear) && firstYear > thisYear) m *= 0.3;
  if (opts.year && t.lastPeriod) {
    const last = Number(t.lastPeriod.slice(0, 4));
    if (Number.isFinite(last) && last < opts.year) m *= last < opts.year - 2 ? 0.3 : 0.7;
    const first = Number(t.firstPeriod.slice(0, 4));
    if (Number.isFinite(first) && first > opts.year) m *= 0.3;
  }
  if (opts.fromYear && t.firstPeriod) {
    const first = Number(t.firstPeriod.slice(0, 4));
    if (Number.isFinite(first) && first > opts.fromYear) m *= 0.3;
  }
  if (opts.timeUnit) {
    if (t.timeUnit === opts.timeUnit) m *= 1.3;
    else if (opts.timeUnit === "Monthly" && t.timeUnit === "Annual") m *= 0.6;
    else if (opts.timeUnit === "Annual" && t.timeUnit !== "Annual") m *= 0.85;
  }
  return m;
}

/** Prefetch metadata for every table under some subject codes or sources (for faster planning and offline work). */
export async function prefetchMetadata(subjectsOrSources: string[], onProgress?: (done: number, total: number, id: string) => void) {
  const tables = loadCatalogue().tables.filter((t) => subjectsOrSources.includes(t.subjectCode) || subjectsOrSources.includes(t.source));
  let done = 0;
  for (const t of tables) {
    try {
      await metadataFor(t.id);
    } catch (err) {
      console.error(`metadata ${t.id} failed:`, err instanceof Error ? err.message : err);
    }
    onProgress?.(++done, tables.length, t.id);
  }
}
