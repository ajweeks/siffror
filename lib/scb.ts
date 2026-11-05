// SCB's Statistikdatabasen through PxWebApi v2, as the "pxweb2" adapter. Source: SCB, CC0.

import { scbTableUrl } from "./sourceLinks";
import { cachedCall, fullTableId, registerAdapter, type CachedResponse, type JsonStat, type SelectionIn, type SourceAdapter, type TableSummary } from "./stats";
import { sourceById, type StructuredSource } from "./sources";

export type { CachedResponse, JsonStat, JsonStatDimension, SelectionIn, TableSummary } from "./stats";

interface TablesPage {
  tables: {
    id: string;
    label: string;
    description: string;
    updated: string;
    firstPeriod: string;
    lastPeriod: string;
    variableNames: string[];
    subjectCode: string;
    timeUnit: string;
    paths: { id: string; label: string }[][];
    discontinued?: boolean | null;
  }[];
  page: { totalElements: number };
}

const adapter: SourceAdapter = {
  /** Every public table in the database, in one call (the API accepts a page size above the total). */
  async listTables(source, opts) {
    const res = await cachedCall<TablesPage>(source.id, `${source.base}/tables?lang=sv&pageSize=10000`, opts);
    return res.data.tables.map((t) => ({
      id: fullTableId(source.id, t.id),
      source: source.id,
      label: t.label,
      description: t.description ?? "",
      updated: t.updated ?? "",
      firstPeriod: t.firstPeriod ?? "",
      lastPeriod: t.lastPeriod ?? "",
      variableNames: t.variableNames ?? [],
      subjectCode: t.subjectCode ?? "",
      timeUnit: t.timeUnit ?? "",
      path: t.paths?.[0] ?? [],
      discontinued: !!t.discontinued,
    }));
  },
  async metadata(source, table, opts) {
    if (!/^TAB\d+$/.test(table)) throw new Error(`Not an SCB table id: ${table}`);
    return (await cachedCall<JsonStat>(source.id, `${source.base}/tables/${table}/metadata?lang=sv`, opts)).data;
  },
  /** Fetch data for an explicit selection (POST, so long value lists fit). */
  async data(source, table, selection, opts) {
    if (!/^TAB\d+$/.test(table)) throw new Error(`Not an SCB table id: ${table}`);
    return cachedCall<JsonStat>(source.id, `${source.base}/tables/${table}/data?lang=sv&outputFormat=json-stat2`, { ...opts, method: "POST", body: { selection } });
  },
  tableUrl(_source, table) {
    return scbTableUrl(table);
  },
};

registerAdapter("pxweb2", adapter);

const SCB: StructuredSource = sourceById("scb")!;

// Thin SCB-specific wrappers kept for scripts and tests.
export const tableMetadata = (id: string, opts: { version?: string; refresh?: boolean } = {}) => adapter.metadata(SCB, id, opts);
export const tableData = (id: string, selection: SelectionIn[], opts: { version?: string; refresh?: boolean } = {}): Promise<CachedResponse<JsonStat>> => adapter.data(SCB, id, selection, opts);
export const tableUrl = (id: string) => adapter.tableUrl(SCB, id);
export const listTables = (opts: { refresh?: boolean } = {}): Promise<TableSummary[]> => adapter.listTables(SCB, opts);
