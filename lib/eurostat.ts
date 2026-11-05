// Eurostat's JSON-stat API: a curated set of datasets (see sources.ts), metadata taken from a
// Sweden-only data call plus the full country list, and data for any selection. Values come back
// sparse ({"17": 8.6}) and are densified so the compute stage sees one shape everywhere.

import { cachedCall, fullTableId, registerAdapter, type CachedResponse, type JsonStat, type SelectionIn, type SourceAdapter, type TableSummary } from "./stats";
import { EUROSTAT_DATASETS, type StructuredSource } from "./sources";

/** EU, EFTA and candidate countries as Eurostat codes them, with Swedish names for the planner. */
export const GEO_SV: Record<string, string> = {
  EU27_2020: "EU (27 länder)", EA20: "Euroområdet (20 länder)", BE: "Belgien", BG: "Bulgarien", CZ: "Tjeckien", DK: "Danmark", DE: "Tyskland", EE: "Estland",
  IE: "Irland", EL: "Grekland", ES: "Spanien", FR: "Frankrike", HR: "Kroatien", IT: "Italien", CY: "Cypern", LV: "Lettland", LT: "Litauen", LU: "Luxemburg",
  HU: "Ungern", MT: "Malta", NL: "Nederländerna", AT: "Österrike", PL: "Polen", PT: "Portugal", RO: "Rumänien", SI: "Slovenien", SK: "Slovakien", FI: "Finland",
  SE: "Sverige", IS: "Island", NO: "Norge", CH: "Schweiz", UK: "Storbritannien", TR: "Turkiet", US: "USA", JP: "Japan",
};

interface EurostatJsonStat extends Omit<JsonStat, "value" | "status"> {
  value: Record<string, number> | (number | null)[];
  status?: Record<string, string>;
  extension?: JsonStat["extension"];
}

function densify(ds: EurostatJsonStat): JsonStat {
  const total = ds.size.reduce((a, b) => a * b, 1);
  let value: (number | null)[];
  if (Array.isArray(ds.value)) value = ds.value;
  else {
    value = new Array<number | null>(total).fill(null);
    for (const [k, v] of Object.entries(ds.value ?? {})) value[Number(k)] = v;
  }
  // Mark the Eurostat time and geo roles the way SCB does, so the rest of the pipeline finds them.
  const role = { ...(ds.role ?? {}), time: ds.role?.time ?? ["time"], geo: ds.role?.geo ?? ["geo"] };
  return { ...ds, value, role, note: ds.note ?? [] };
}

const dataUrl = (source: StructuredSource, code: string, params: Record<string, string[]>) => {
  const q = new URLSearchParams({ format: "JSON", lang: "EN" });
  for (const [k, vs] of Object.entries(params)) for (const v of vs) q.append(k, v);
  return `${source.base}/${code}?${q}`;
};

const adapter: SourceAdapter = {
  async listTables(source) {
    return EUROSTAT_DATASETS.map((d) => ({
      id: fullTableId(source.id, d.code),
      source: source.id,
      label: `${d.labelSv} (Eurostat ${d.code})`,
      description: "",
      updated: "",
      firstPeriod: "",
      lastPeriod: "",
      variableNames: ["geo (land)", "time"],
      subjectCode: "EU",
      timeUnit: d.timeUnit,
      path: [{ id: "EU", label: "EU-jämförelser (Eurostat)" }],
      discontinued: false,
    }));
  },
  async metadata(source, table, opts) {
    // Sweden's slice carries every other dimension in full; the geo list is added from the static map.
    const res = await cachedCall<EurostatJsonStat>(source.id, dataUrl(source, table, { geo: ["SE"] }), opts);
    const ds = densify(res.data);
    const geo = ds.dimension.geo;
    if (geo) {
      const codes = Object.keys(GEO_SV);
      geo.category = { index: Object.fromEntries(codes.map((c, i) => [c, i])), label: { ...GEO_SV } };
      geo.extension = { ...(geo.extension ?? {}), elimination: false };
    }
    for (const d of Object.values(ds.dimension)) d.extension = { elimination: false, ...(d.extension ?? {}) };
    delete ds.value;
    ds.label = `${EUROSTAT_DATASETS.find((d) => d.code === table)?.labelSv ?? ds.label} (Eurostat ${table})`;
    return ds;
  },
  async data(source, table, selection, opts) {
    const params: Record<string, string[]> = {};
    for (const s of selection) params[s.variableCode] = s.valueCodes;
    const res = await cachedCall<EurostatJsonStat>(source.id, dataUrl(source, table, params), opts);
    return { ...res, data: densify(res.data) } as CachedResponse<JsonStat>;
  },
  tableUrl(_source, table) {
    return `https://ec.europa.eu/eurostat/databrowser/view/${table}/default/table?lang=en`;
  },
};

registerAdapter("eurostat", adapter);
