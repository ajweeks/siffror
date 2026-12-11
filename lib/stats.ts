// One door to every structured source: cached, per-source rate-limited HTTP, and dispatch of
// catalogue, metadata and data calls by table id ("scb:TAB6387", "fohm:A_Mo8/…/x.px",
// "eurostat:une_rt_m"). Every response a verdict rests on is kept on disk with its retrieval time.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";
import { sourceById, STRUCTURED_SOURCES, type StructuredSource } from "./sources";

export const CACHE_DIR = () => path.join(dataDir(), "cache");

export interface CachedResponse<T = unknown> {
  key: string;
  url: string;
  method: "GET" | "POST";
  body: unknown;
  retrievedAt: string;
  status: number;
  data: T;
  /** Whether this call was served from the cache. */
  cached: boolean;
}

export class SourceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 24);

// ---------- per-source throttle ----------

const WINDOW_MS = 10_000;
const buckets = new Map<string, { recent: number[]; chain: Promise<unknown> }>();

function throttle<T>(sourceId: string, perWindow: number, fn: () => Promise<T>): Promise<T> {
  const b = buckets.get(sourceId) ?? { recent: [], chain: Promise.resolve() };
  buckets.set(sourceId, b);
  const run = async (): Promise<T> => {
    const now = Date.now();
    while (b.recent.length && b.recent[0] < now - WINDOW_MS) b.recent.shift();
    if (b.recent.length >= perWindow) {
      await new Promise((r) => setTimeout(r, b.recent[0] + WINDOW_MS - now + 50));
      return run();
    }
    b.recent.push(Date.now());
    return fn();
  };
  const p = b.chain.then(run, run);
  b.chain = p.catch(() => {});
  return p;
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let delay = 1500;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(90_000) });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
      continue;
    }
    return res;
  }
}

export interface CallOptions {
  method?: "GET" | "POST";
  body?: unknown;
  /** Skip the cache and fetch again. */
  refresh?: boolean;
  /** Extra text in the cache key, e.g. the table's `updated` stamp so a refreshed table gets fresh data. */
  version?: string;
  /** Accept a non-JSON body (returned as text). */
  text?: boolean;
}

/** One HTTP call to a source, through its cache and rate limit. 4xx/5xx throw SourceError. */
export async function cachedCall<T = unknown>(sourceId: string, url: string, opts: CallOptions = {}): Promise<CachedResponse<T>> {
  const source = sourceById(sourceId);
  if (!source) throw new Error(`Unknown source "${sourceId}".`);
  const method = opts.method ?? "GET";
  const bodyText = opts.body === undefined ? "" : JSON.stringify(opts.body);
  const key = sha(`${method} ${url}\n${opts.version ?? ""}\n${bodyText}`);
  const dir = path.join(CACHE_DIR(), sourceId);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${key}.json`);
  if (!opts.refresh && fs.existsSync(file)) {
    try {
      return { ...(JSON.parse(fs.readFileSync(file, "utf8")) as CachedResponse<T>), cached: true };
    } catch {
      // Unreadable entry: fetch again.
    }
  }
  const res = await throttle(sourceId, source.rate, () =>
    fetchWithRetry(url, {
      method,
      headers: { accept: "application/json", "user-agent": "stammer-siffrorna/0.1 (research prototype)", ...(bodyText ? { "content-type": "application/json" } : {}) },
      body: bodyText || undefined,
    }),
  );
  const text = await res.text();
  if (!res.ok) throw new SourceError(res.status, `${source.short} svarade ${res.status} för ${url}: ${text.slice(0, 300)}`);
  let data: T;
  if (opts.text) data = text as unknown as T;
  else {
    try {
      data = JSON.parse(text) as T;
    } catch {
      throw new SourceError(res.status, `${source.short} svarade med något annat än JSON för ${url}: ${text.slice(0, 200)}`);
    }
  }
  const out: CachedResponse<T> = { key, url, method, body: opts.body ?? null, retrievedAt: new Date().toISOString(), status: res.status, data, cached: false };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

// ---------- JSON-stat 2 shapes (shared by every source) ----------

export interface JsonStatDimension {
  label: string;
  category: {
    index: Record<string, number> | string[];
    label: Record<string, string>;
    unit?: Record<string, { base: string; decimals: number }>;
  };
  extension?: {
    elimination?: boolean;
    eliminationValueCode?: string;
    show?: string;
    refperiod?: Record<string, string>;
    measuringType?: Record<string, string>;
    priceType?: Record<string, string>;
    adjustment?: Record<string, string>;
    basePeriod?: Record<string, string>;
    note?: unknown;
    codeLists?: { id: string; label: string; type: string }[];
    codelists?: { id: string; label: string; type: string }[];
  };
}

export interface JsonStat {
  version: string;
  class: string;
  label: string;
  source: string;
  updated: string;
  note?: string[];
  role?: { time?: string[]; metric?: string[]; geo?: string[] };
  id: string[];
  size: number[];
  dimension: Record<string, JsonStatDimension>;
  value?: (number | null)[];
  status?: Record<string, string>;
  extension?: { px?: Record<string, unknown>; noteMandatory?: Record<string, boolean>; [k: string]: unknown };
}

export interface SelectionIn {
  variableCode: string;
  valueCodes: string[];
}

/** A table as the catalogue lists it. */
export interface TableSummary {
  /** Namespaced id: "scb:TAB6387", "fohm:A_Mo8/1_Tidigalivet/…/x.px", "eurostat:une_rt_m". */
  id: string;
  source: string;
  label: string;
  description: string;
  updated: string;
  firstPeriod: string;
  lastPeriod: string;
  variableNames: string[];
  subjectCode: string;
  timeUnit: string;
  /** Subject path, e.g. ["Arbetsmarknad", "Arbetskraftsundersökningarna (AKU)", "…"]. */
  path: { id: string; label: string }[];
  discontinued: boolean;
}

/** "scb:TAB6387" → { source: "scb", table: "TAB6387" }; a bare "TAB6387" is SCB (older records). */
export function parseTableId(id: string): { source: string; table: string } {
  const i = id.indexOf(":");
  if (i < 0) return { source: "scb", table: id };
  return { source: id.slice(0, i), table: id.slice(i + 1) };
}

export const fullTableId = (source: string, table: string) => `${source}:${table}`;

/** What each kind of source must implement. */
export interface SourceAdapter {
  listTables(source: StructuredSource, opts: { refresh?: boolean }): Promise<TableSummary[]>;
  metadata(source: StructuredSource, table: string, opts: { version?: string; refresh?: boolean }): Promise<JsonStat>;
  data(source: StructuredSource, table: string, selection: SelectionIn[], opts: { version?: string; refresh?: boolean }): Promise<CachedResponse<JsonStat>>;
  tableUrl(source: StructuredSource, table: string): string;
}

const adapters = new Map<string, SourceAdapter>();
export const registerAdapter = (kind: string, a: SourceAdapter) => adapters.set(kind, a);

function adapterFor(sourceId: string): { source: StructuredSource; adapter: SourceAdapter } {
  const source = sourceById(sourceId);
  if (!source) throw new Error(`Okänd källa "${sourceId}".`);
  const adapter = adapters.get(source.kind);
  if (!adapter) throw new Error(`Ingen adapter för ${source.kind}.`);
  return { source, adapter };
}

export const listTablesOf = (sourceId: string, opts: { refresh?: boolean } = {}) => {
  const { source, adapter } = adapterFor(sourceId);
  return adapter.listTables(source, opts);
};
export const metadataOf = (id: string, opts: { version?: string; refresh?: boolean } = {}) => {
  const { source: sid, table } = parseTableId(id);
  const { source, adapter } = adapterFor(sid);
  return adapter.metadata(source, table, opts);
};
export const dataOf = (id: string, selection: SelectionIn[], opts: { version?: string; refresh?: boolean } = {}) => {
  const { source: sid, table } = parseTableId(id);
  const { source, adapter } = adapterFor(sid);
  return adapter.data(source, table, selection, opts);
};
export const tableUrlOf = (id: string) => {
  const { source: sid, table } = parseTableId(id);
  const { source, adapter } = adapterFor(sid);
  return adapter.tableUrl(source, table);
};
export const sourceShort = (id: string) => sourceById(parseTableId(id).source)?.short ?? parseTableId(id).source;

/** Ensure every adapter module has registered itself. */
export function loadAdapters() {
  if (adapters.size >= 4) return;
  // Required lazily to avoid an import cycle: the adapters import this module.
  /* eslint-disable @typescript-eslint/no-require-imports */
  require("./scb");
  require("./pxweb1");
  require("./eurostat");
  require("./kolada");
}

export const ALL_SOURCE_IDS = STRUCTURED_SOURCES.map((s) => s.id);
