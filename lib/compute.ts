// Stages 5 and 6: fetch the cells a StatQuery names and do the arithmetic, with a trace a reviewer
// can follow. Also fetches "probes" (the series over time, and the other values of each small
// dimension) so the comparison stage can diagnose what a wrong figure may have been.

import { cellsOf, codesOf, findCell, unitOf } from "./jsonstat";
import { formatSv } from "./numbers";
import { dataOf, loadAdapters, parseTableId, sourceShort, tableUrlOf, type JsonStat } from "./stats";
import { getTable } from "./catalogue";
import type { Cell, Computation, Selection, StatQuery, Unit } from "./types";

export interface UnitScale {
  unit: Unit;
  scale: number;
  scbUnit: string;
}

/**
 * What unit a cell's value is in, from the content variable's unit and the labels of the cell's
 * coordinates ("arbetslöshetstal, procent" beats a mixed "tusental/procent" unit).
 */
export function inferUnit(ds: JsonStat, cell: Cell): UnitScale {
  const metric = ds.role?.metric?.[0] ?? "ContentsCode";
  const contentCode = cell.coords[metric]?.code;
  const base = (contentCode ? unitOf(ds, contentCode) : "").toLowerCase();
  const labels = Object.values(cell.coords).map((c) => c.label.toLowerCase());
  const scbUnit = base || labels.find((l) => /procent|tal|kronor|index/.test(l)) || "";
  // Coordinate labels first ("arbetslösa, 1 000-tal" / "arbetslöshetstal, procent"): the content
  // unit can be a mixed "tusental/procent" that only the labels resolve.
  const fromText = (text: string): UnitScale | null => {
    // Eurostat labels its units in English ("Percentage of gross domestic product (GDP)").
    if (/procentenhet|percentage point/.test(text)) return { unit: "procentenheter", scale: 1, scbUnit };
    if (/\bprocent\b|%|andel|\bgrad\b|tal, ?procent|\bpercent(age)?\b|\bper cent\b/.test(text)) return { unit: "procent", scale: 1, scbUnit };
    if (/promille/.test(text)) return { unit: "promille", scale: 1, scbUnit };
    if (/mdkr|miljarder kr/.test(text)) return { unit: "kronor", scale: 1e9, scbUnit };
    if (/mnkr|mkr|miljoner kr|miljoner kronor/.test(text)) return { unit: "kronor", scale: 1e6, scbUnit };
    if (/tkr|tusen(tals)? kr/.test(text)) return { unit: "kronor", scale: 1e3, scbUnit };
    if (/kronor|\bkr\b|\bsek\b/.test(text)) return { unit: "kronor", scale: 1, scbUnit };
    if (/index/.test(text)) return { unit: "index", scale: 1, scbUnit };
    if (/1 ?000-tal|tusental|\btusen\b|1000-tal/.test(text)) return { unit: "antal", scale: 1e3, scbUnit };
    if (/miljoner/.test(text)) return { unit: "antal", scale: 1e6, scbUnit };
    if (/\bantal\b/.test(text)) return { unit: "antal", scale: 1, scbUnit };
    return null;
  };
  // A clear content unit wins ("procent", "antal", "tusental"). A mixed one ("tusental/procent")
  // is resolved by the cell's other coordinate labels; dimension labels alone are the last resort,
  // since a label like "Konsumentprisindex (KPI)" says what is measured, not the unit.
  const mixed = base.includes("/");
  const metricLabel = cell.coords[metric]?.label.toLowerCase() ?? "";
  const others = labels.filter((l) => l !== metricLabel);
  const unitLike = (l: string) => /procent|percent|\btal\b|-tal|tusental|kronor|\bkr\b|antal|miljon|miljard|promille/.test(l);
  return (
    (mixed ? null : fromText(base)) ??
    fromText(others.filter(unitLike).join(" | ")) ??
    fromText(metricLabel) ??
    (mixed ? fromText(base.split("/")[0]) : null) ??
    fromText(labels.join(" | ")) ?? { unit: "antal", scale: 1, scbUnit }
  );
}

const describe = (cell: Cell, ds: JsonStat) =>
  Object.entries(cell.coords)
    .map(([dim, c]) => `${ds.dimension[dim]?.label ?? dim} = ${c.label}`)
    .join("; ");

/** Expand "*" and drop nothing else: the selection as SCB should receive it. */
function expand(ds: JsonStat, sel: Selection[]): Selection[] {
  return sel.map((s) => ({ variableCode: s.variableCode, valueCodes: s.valueCodes.includes("*") ? codesOf(ds, s.variableCode) : s.valueCodes }));
}

const where = (sel: Selection[], pick: Record<string, string> = {}): Record<string, string> => {
  const w: Record<string, string> = {};
  for (const s of sel) if (s.valueCodes.length === 1 && s.valueCodes[0] !== "*") w[s.variableCode] = s.valueCodes[0];
  return { ...w, ...pick };
};

export interface Probes {
  /** The queried cell(s) over every period in the table. */
  series: { cells: Cell[]; unit: UnitScale } | null;
  /** The queried cell at the (last) period, across every value of one other dimension. */
  byDim: { dim: string; labelSv: string; cells: Cell[] }[];
  cacheKeys: string[];
}

export interface RunResult {
  computation: Computation;
  probes: Probes;
}

export class ComputeError extends Error {}

/** Fetch and compute. Throws ComputeError with a Swedish message when a needed value is missing. */
export async function runQuery(q: StatQuery, ds: JsonStat): Promise<RunResult> {
  loadAdapters();
  const t = getTable(q.tableId);
  const tableId = t?.id ?? q.tableId;
  const version = t?.updated ?? ds.updated;
  const timeDim = ds.role?.time?.[0] ?? "Tid";
  const selection = expand(ds, q.selection);
  const main = await dataOf(tableId, selection, { version });
  const cells = cellsOf(main.data);
  const cacheKeys = [main.key];
  const trace: string[] = [];
  const timeSel = q.selection.find((s) => s.variableCode === timeDim);
  const need = (cell: Cell | undefined, what: string): Cell => {
    if (!cell) throw new ComputeError(`Cellen för ${what} fanns inte i svaret från SCB.`);
    if (cell.value === null) throw new ComputeError(`SCB redovisar inget värde för ${what} (${cell.status ?? ".."}): ${describe(cell, ds)}.`);
    return cell;
  };
  const fmt = (v: number, u: UnitScale) => formatSv(v * u.scale, u.unit, 2);

  let result: number;
  let resultUnit: Unit;
  let unitScale: UnitScale;
  let used: Cell[] = [];

  if (q.operation === "level") {
    const cell = need(cells.find((c) => c.value !== null) ?? cells[0], "nivån");
    unitScale = inferUnit(ds, cell);
    used = [cell];
    result = cell.value! * unitScale.scale;
    resultUnit = unitScale.unit;
    trace.push(`Cell: ${describe(cell, ds)} → ${cell.value} (${unitScale.scbUnit || unitScale.unit})`);
    if (unitScale.scale !== 1) trace.push(`Skala: ${cell.value} × ${unitScale.scale} = ${formatSv(result, resultUnit, 2)}`);
    trace.push(`Resultat: ${formatSv(result, resultUnit, 2)}`);
  } else if (q.operation === "absolute_change" || q.operation === "percent_change" || q.operation === "percentage_point_change") {
    const [from, to] = timeSel!.valueCodes;
    const a = need(findCell(cells, where(q.selection, { [timeDim]: from })), `startperioden ${from}`);
    const b = need(findCell(cells, where(q.selection, { [timeDim]: to })), `slutperioden ${to}`);
    unitScale = inferUnit(ds, b);
    used = [a, b];
    trace.push(`Från (${from}): ${describe(a, ds)} → ${a.value}`);
    trace.push(`Till (${to}): ${describe(b, ds)} → ${b.value}`);
    if (q.operation === "percent_change") {
      if (a.value === 0) throw new ComputeError("Startvärdet är 0, så en procentuell förändring kan inte beräknas.");
      result = ((b.value! - a.value!) / a.value!) * 100;
      resultUnit = "procent";
      trace.push(`Förändring: (${b.value} − ${a.value}) / ${a.value} × 100 = ${formatSv(result, "procent", 2)}`);
    } else {
      result = (b.value! - a.value!) * unitScale.scale;
      resultUnit = q.operation === "percentage_point_change" || unitScale.unit === "procent" ? "procentenheter" : unitScale.unit;
      trace.push(`Förändring: ${b.value} − ${a.value} = ${b.value! - a.value!}${unitScale.scale !== 1 ? ` × ${unitScale.scale}` : ""} = ${formatSv(result, resultUnit, 2)}`);
    }
  } else if (q.operation === "share" || q.operation === "ratio") {
    const num = need(cells.find((c) => c.value !== null) ?? cells[0], "täljaren");
    const den = await dataOf(tableId, expand(ds, q.denominator!), { version });
    cacheKeys.push(den.key);
    const dcells = cellsOf(den.data);
    const d = need(dcells.find((c) => c.value !== null) ?? dcells[0], "nämnaren");
    unitScale = inferUnit(ds, num);
    const dUnit = inferUnit(ds, d);
    used = [num, d];
    if (d.value === 0) throw new ComputeError("Nämnaren är 0.");
    const ratio = (num.value! * unitScale.scale) / (d.value! * dUnit.scale);
    trace.push(`Täljare: ${describe(num, ds)} → ${num.value}${unitScale.scale !== 1 ? ` × ${unitScale.scale}` : ""}`);
    trace.push(`Nämnare: ${describe(d, ds)} → ${d.value}${dUnit.scale !== 1 ? ` × ${dUnit.scale}` : ""}`);
    if (q.operation === "share") {
      result = ratio * 100;
      resultUnit = "procent";
      trace.push(`Andel: ${fmt(num.value!, unitScale)} / ${fmt(d.value!, dUnit)} × 100 = ${formatSv(result, "procent", 2)}`);
    } else {
      result = ratio;
      resultUnit = "gånger";
      trace.push(`Kvot: ${fmt(num.value!, unitScale)} / ${fmt(d.value!, dUnit)} = ${formatSv(result, "gånger", 2)}`);
    }
  } else {
    // rank
    const over = q.rankOver!;
    const ranked = cells.filter((c) => c.value !== null).sort((a, b) => b.value! - a.value!);
    const idx = ranked.findIndex((c) => c.coords[over]?.code === q.rankTarget);
    if (idx < 0) throw new ComputeError(`Värdet för ${q.rankTarget} saknas i tabellen.`);
    unitScale = inferUnit(ds, ranked[idx]);
    used = [ranked[idx]];
    result = idx + 1;
    resultUnit = "annan";
    trace.push(`Rangordning av ${ranked.length} värden (högst först): ${ranked.slice(0, 5).map((c) => `${c.coords[over].label} ${c.value}`).join(", ")}${ranked.length > 5 ? ", …" : ""}`);
    trace.push(`${ranked[idx].coords[over].label} (${ranked[idx].value}) ligger på plats ${result} av ${ranked.length}.`);
  }

  // "16 procent saknar behörighet" from a table of those who have it: the remainder, by code.
  if (q.complement) {
    if ((q.operation !== "level" && q.operation !== "share") || resultUnit !== "procent")
      throw new ComputeError("Andelen som inte har egenskapen (100 − andelen) kan bara beräknas för en andel i procent.");
    const has = result;
    result = 100 - has;
    trace.push(`Andel som inte har egenskapen: 100 − ${formatSv(has, "procent", 2)} = ${formatSv(result, "procent", 2)}`);
  }

  // Probes for diagnosis and sensitivity: the series over time, and each small dimension's other values.
  // Skipped for a complement, whose probed cells would be the uncomplemented share.
  const probes: Probes = { series: null, byDim: [], cacheKeys: [] };
  if (q.operation !== "rank" && q.operation !== "share" && q.operation !== "ratio" && !q.complement) {
    try {
      const allTime = selection.map((s) => (s.variableCode === timeDim ? { variableCode: timeDim, valueCodes: codesOf(ds, timeDim) } : s));
      const series = await dataOf(tableId, allTime, { version });
      probes.cacheKeys.push(series.key);
      probes.series = { cells: cellsOf(series.data), unit: unitScale };
    } catch {
      // Probing is best effort.
    }
    const lastTime = timeSel ? timeSel.valueCodes[timeSel.valueCodes.length - 1] : null;
    const dims = Object.keys(ds.dimension).filter((d) => d !== timeDim && codesOf(ds, d).length > 1 && codesOf(ds, d).length <= 80);
    for (const dim of dims.slice(0, 4)) {
      try {
        const sel = selection.map((s) =>
          s.variableCode === dim ? { variableCode: dim, valueCodes: codesOf(ds, dim) } : s.variableCode === timeDim && lastTime ? { variableCode: timeDim, valueCodes: [lastTime] } : s,
        );
        if (!sel.some((s) => s.variableCode === dim)) sel.push({ variableCode: dim, valueCodes: codesOf(ds, dim) });
        const res = await dataOf(tableId, sel, { version });
        probes.cacheKeys.push(res.key);
        probes.byDim.push({ dim, labelSv: ds.dimension[dim].label, cells: cellsOf(res.data) });
      } catch {
        // Best effort.
      }
    }
  }

  const computation: Computation = {
    tableId,
    sourceId: parseTableId(tableId).source,
    sourceShort: sourceShort(tableId),
    tableLabel: ds.label,
    tableUrl: tableUrlOf(tableId),
    scbUnit: unitScale.scbUnit,
    scale: unitScale.scale,
    cells: used,
    result,
    resultUnit,
    traceSv: trace,
    tableUpdated: ds.updated,
    retrievedAt: main.retrievedAt,
    cacheKeys,
  };
  return { computation, probes };
}
