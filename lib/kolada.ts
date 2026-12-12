// Kolada (api.kolada.se/v3): about 6 000 key figures for Sweden's 290 municipalities and 21 regions,
// run by RKA (owned by the state and SKR). Each KPI becomes one table with three dimensions, as
// JSON-stat so the planner and compute stage see the same shape as SCB:
//   region (municipalities or regions, plus "0000" Riket), kon (T, and K/M when divided), tid (years).
// A content dimension carries the KPI's title, which holds its unit ("andel (%)", "antal", "kr/inv").

import { cachedCall, fullTableId, registerAdapter, type CachedResponse, type JsonStat, type SourceAdapter, type TableSummary } from "./stats";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";
import type { StructuredSource } from "./sources";

interface Kpi {
  id: string;
  title: string;
  description: string;
  is_divided_by_gender: boolean;
  municipality_type: "K" | "L" | "A";
  operating_area: string;
  /** The next planned release, not the last one. */
  publication_date: string | null;
  /** The period the next release will add, so the latest published is the year before. */
  publ_period: string | null;
}
interface Municipality {
  id: string;
  title: string;
  type: "K" | "L";
}
interface Page<T> {
  values: T[];
  next_url: string | null;
}
interface DataPoint {
  kpi: string;
  municipality: string;
  period: number;
  values: { gender: string; value: number | null }[];
}

const GENDER_SV: Record<string, string> = { T: "Totalt", K: "Kvinnor", M: "Män" };

async function all<T>(source: StructuredSource, first: string, opts: { refresh?: boolean }): Promise<T[]> {
  const out: T[] = [];
  for (let url: string | null = first; url; ) {
    const res: CachedResponse<Page<T>> = await cachedCall<Page<T>>(source.id, url, opts);
    out.push(...res.data.values);
    url = res.data.next_url;
  }
  return out;
}

const kpis = (source: StructuredSource, opts: { refresh?: boolean } = {}) => all<Kpi>(source, `${source.base}/kpi?per_page=5000`, opts);
const municipalities = (source: StructuredSource, opts: { refresh?: boolean } = {}) => all<Municipality>(source, `${source.base}/municipality?per_page=1000`, opts);

async function kpi(source: StructuredSource, id: string, opts: { refresh?: boolean }): Promise<Kpi> {
  const k = (await kpis(source, opts)).find((x) => x.id === id);
  if (!k) throw new Error(`Kolada har inget nyckeltal ${id}.`);
  return k;
}

/** The latest year with published data: the year before the one the next release will add. */
export function latestPeriod(k: Pick<Kpi, "publ_period">): number | null {
  const next = Number(k.publ_period);
  return Number.isFinite(next) && next > 0 ? next - 1 : null;
}

/** "(-2024)" in a title marks a KPI that is no longer updated. */
const discontinued = (title: string) => /\(-\d{4}\)/.test(title);

/** The table's shape. Years are those with a national value, or up to the latest published year. */
async function shape(source: StructuredSource, k: Kpi, opts: { refresh?: boolean }) {
  const regions = (await municipalities(source, opts)).filter((m) => m.id === "0000" || k.municipality_type === "A" || m.type === k.municipality_type);
  const national = await cachedCall<Page<DataPoint>>(source.id, `${source.base}/data/kpi/${k.id}/municipality/0000?per_page=5000`, opts);
  let years = [...new Set(national.data.values.map((v) => v.period))].sort((a, b) => a - b);
  if (!years.length) {
    const last = latestPeriod(k) ?? new Date().getFullYear() - 1;
    years = Array.from({ length: 15 }, (_, i) => last - 14 + i);
  }
  const genders = k.is_divided_by_gender ? ["T", "K", "M"] : ["T"];
  return { regions, years, genders };
}

function jsonStat(k: Kpi, s: { regions: Municipality[]; years: number[]; genders: string[] }, value?: (number | null)[]): JsonStat {
  const index = (codes: string[]) => Object.fromEntries(codes.map((c, i) => [c, i]));
  const years = s.years.map(String);
  return {
    version: "2.0",
    class: "dataset",
    label: `${k.title} (Kolada ${k.id})`,
    source: "Kolada",
    // Kolada's publication_date is the next planned release, not the last one: no update date is known.
    updated: "",
    note: [k.description],
    role: { time: ["tid"], geo: ["region"], metric: ["ContentsCode"] },
    id: ["ContentsCode", "region", "kon", "tid"],
    size: [1, s.regions.length, s.genders.length, years.length],
    dimension: {
      ContentsCode: { label: "tabellinnehåll", category: { index: { [k.id]: 0 }, label: { [k.id]: k.title } }, extension: { elimination: false } },
      region: { label: "kommun eller region", category: { index: index(s.regions.map((m) => m.id)), label: Object.fromEntries(s.regions.map((m) => [m.id, m.id === "0000" ? "Riket" : m.title])) }, extension: { elimination: false } },
      kon: { label: "kön", category: { index: index(s.genders), label: Object.fromEntries(s.genders.map((g) => [g, GENDER_SV[g]])) }, extension: { elimination: true, eliminationValueCode: "T" } },
      tid: { label: "år", category: { index: index(years), label: Object.fromEntries(years.map((y) => [y, y])) }, extension: { elimination: false } },
    },
    ...(value ? { value } : {}),
  };
}

/** Where the place names live, for the catalogue's ranking (lib/catalogue.ts reads them). */
export const PLACES_FILE = () => path.join(dataDir(), "catalogue", "kolada-places.json");

const adapter: SourceAdapter = {
  async listTables(source, opts) {
    const list = await kpis(source, opts);
    const places = (await municipalities(source, opts)).filter((m) => m.id !== "0000").map((m) => m.title);
    fs.mkdirSync(path.dirname(PLACES_FILE()), { recursive: true });
    fs.writeFileSync(PLACES_FILE(), JSON.stringify(places) + "\n");
    return list.map(
      (k): TableSummary => ({
        id: fullTableId(source.id, k.id),
        source: source.id,
        label: `${k.title} (Kolada ${k.id})`,
        description: k.description,
        updated: "",
        firstPeriod: "",
        lastPeriod: String(latestPeriod(k) ?? ""),
        variableNames: ["kommun eller region", ...(k.is_divided_by_gender ? ["kön"] : []), "år"],
        subjectCode: "KOLADA",
        timeUnit: "Annual",
        path: [
          { id: "KOLADA", label: "Kommuner och regioner (Kolada)" },
          { id: k.operating_area, label: k.operating_area },
        ],
        discontinued: discontinued(k.title),
      }),
    );
  },
  async metadata(source, table, opts) {
    const k = await kpi(source, table, opts);
    return jsonStat(k, await shape(source, k, opts));
  },
  async data(source, table, selection, opts) {
    const k = await kpi(source, table, opts);
    const full = await shape(source, k, opts);
    const pick = (code: string) => selection.find((s) => s.variableCode === code)?.valueCodes;
    const regionCodes = pick("region") ?? ["0000"];
    const s = {
      regions: full.regions.filter((m) => regionCodes.includes(m.id)),
      years: full.years.filter((y) => (pick("tid") ?? full.years.map(String)).includes(String(y))),
      genders: full.genders.filter((g) => (pick("kon") ?? ["T"]).includes(g)),
    };
    const url = `${source.base}/data/kpi/${k.id}/municipality/${s.regions.map((m) => m.id).join(",")}/year/${s.years.join(",")}?per_page=5000`;
    const res = await cachedCall<Page<DataPoint>>(source.id, url, opts);
    // Dense values in id order: ContentsCode (1) × region × kon × tid.
    const value = new Array<number | null>(s.regions.length * s.genders.length * s.years.length).fill(null);
    for (const p of res.data.values) {
      const r = s.regions.findIndex((m) => m.id === p.municipality);
      const t = s.years.indexOf(p.period);
      if (r < 0 || t < 0) continue;
      for (const v of p.values) {
        const g = s.genders.indexOf(v.gender);
        if (g >= 0) value[(r * s.genders.length + g) * s.years.length + t] = v.value;
      }
    }
    return { ...res, data: jsonStat(k, s, value) } as unknown as CachedResponse<JsonStat>;
  },
  tableUrl(source, table) {
    return `${source.base}/kpi/${table}`;
  },
};

registerAdapter("kolada", adapter);
