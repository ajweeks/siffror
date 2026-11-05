// PxWeb API v1, as run by Folkhälsomyndigheten, Konjunkturinstitutet and many other Swedish
// agencies: a folder tree of tables, a metadata shape of its own, and JSON-stat 2 data on POST.

import { cachedCall, fullTableId, registerAdapter, type CachedResponse, type JsonStat, type SelectionIn, type SourceAdapter, type TableSummary } from "./stats";
import type { StructuredSource } from "./sources";

interface Node {
  id: string;
  type: "l" | "t";
  text: string;
  /** Some servers give the table's update time here. */
  updated?: string;
}

interface V1Meta {
  title: string;
  variables: { code: string; text: string; values: string[]; valueTexts: string[]; elimination?: boolean; time?: boolean }[];
}

const enc = (s: string) => encodeURIComponent(s);
const tablePath = (table: string) => table.split("/").map(enc).join("/");

/** Walk one database's folder tree and list every table with its subject path. */
async function walk(source: StructuredSource, db: string, path: string[], labels: string[], out: TableSummary[], opts: { refresh?: boolean }, depth = 0) {
  const url = `${source.base}/${enc(db)}/${path.map(enc).join("/")}${path.length ? "/" : ""}`;
  let nodes: Node[];
  try {
    nodes = (await cachedCall<Node[]>(source.id, url, opts)).data;
  } catch (err) {
    console.error(`${source.id}: ${url} failed:`, err instanceof Error ? err.message : err);
    return;
  }
  if (!Array.isArray(nodes)) return;
  for (const n of nodes) {
    const text = (n.text ?? "").replace(/\s+/g, " ").trim();
    if (n.type === "t") {
      const table = [db, ...path, n.id].join("/");
      const periods = text.match(/(\d{4}(?:[MK]\d{1,2})?)\s*[-–]\s*(\d{4}(?:[MK]\d{1,2})?)/);
      out.push({
        id: fullTableId(source.id, table),
        source: source.id,
        label: text,
        description: "",
        updated: n.updated ?? "",
        firstPeriod: periods?.[1] ?? "",
        lastPeriod: periods?.[2] ?? "",
        variableNames: [],
        subjectCode: path[0] ?? db,
        timeUnit: /månad/i.test(text) ? "Monthly" : /kvartal/i.test(text) ? "Quarterly" : /vecka/i.test(text) ? "Weekly" : "Annual",
        path: [{ id: db, label: db }, ...path.map((p, i) => ({ id: p, label: labels[i] ?? p }))],
        discontinued: false,
      });
    } else if (n.type === "l" && depth < 8) {
      await walk(source, db, [...path, n.id], [...labels, text], out, opts, depth + 1);
    }
  }
}

/** v1 metadata as a JSON-stat 2 dataset without values, so the planner and validator need no special case. */
export function v1ToJsonStat(meta: V1Meta, updated = ""): JsonStat {
  const dimension: JsonStat["dimension"] = {};
  const id: string[] = [];
  const size: number[] = [];
  let time: string | undefined;
  for (const v of meta.variables) {
    id.push(v.code);
    size.push(v.values.length);
    if (v.time) time = v.code;
    dimension[v.code] = {
      label: v.text,
      category: {
        index: Object.fromEntries(v.values.map((c, i) => [c, i])),
        label: Object.fromEntries(v.values.map((c, i) => [c, v.valueTexts[i] ?? c])),
      },
      extension: { elimination: !!v.elimination },
    };
  }
  if (!time) time = id.find((d) => /^(år|tid|månad|kvartal|period|vecka)/i.test(d)) ?? id[id.length - 1];
  return {
    version: "2.0",
    class: "dataset",
    label: meta.title,
    source: "",
    updated,
    role: { time: [time] },
    id,
    size,
    dimension,
  };
}

const adapter: SourceAdapter = {
  async listTables(source, opts) {
    const out: TableSummary[] = [];
    for (const db of source.databases ?? []) await walk(source, db, [], [], out, opts);
    return out;
  },
  async metadata(source, table, opts) {
    const [db, ...rest] = table.split("/");
    const url = `${source.base}/${enc(db)}/${rest.map(enc).join("/")}`;
    const res = await cachedCall<V1Meta>(source.id, url, opts);
    return v1ToJsonStat(res.data, res.retrievedAt);
  },
  async data(source, table, selection, opts) {
    const [db, ...rest] = table.split("/");
    const url = `${source.base}/${enc(db)}/${rest.map(enc).join("/")}`;
    const body = {
      query: selection.map((s) => ({ code: s.variableCode, selection: { filter: "item", values: s.valueCodes } })),
      response: { format: "json-stat2" },
    };
    const res = (await cachedCall<JsonStat>(source.id, url, { ...opts, method: "POST", body })) as CachedResponse<JsonStat>;
    // Eliminated content variables come back as a one-value "ContentsCode" dimension; keep as is.
    return res;
  },
  tableUrl(source, table) {
    // The v1 web UI mirrors the API path.
    const [db, ...rest] = table.split("/");
    return `${source.base.replace(/\/api\/v1\/sv$/, "")}/pxweb/sv/${enc(db)}/${rest.map(enc).join("/")}`;
  },
};

registerAdapter("pxweb1", adapter);

export { tablePath };
