// Reading JSON-stat 2 datasets as SCB serves them: dimension order, row-major values, and the
// labels of every coordinate, so a cell can be shown with its full address.

import type { JsonStat } from "./stats";
import type { Cell } from "./types";

/** Value codes of a dimension in index order. */
export function codesOf(ds: JsonStat, dim: string): string[] {
  const idx = ds.dimension[dim]?.category.index;
  if (!idx) return [];
  if (Array.isArray(idx)) return idx;
  return Object.entries(idx)
    .sort((a, b) => a[1] - b[1])
    .map(([code]) => code);
}

export function labelOf(ds: JsonStat, dim: string, code: string): string {
  return ds.dimension[dim]?.category.label?.[code] ?? code;
}

/** Every cell in the dataset with its coordinates. */
export function cellsOf(ds: JsonStat): Cell[] {
  const dims = ds.id;
  const codes = dims.map((d) => codesOf(ds, d));
  const total = ds.size.reduce((a, b) => a * b, 1);
  const values = ds.value ?? [];
  const out: Cell[] = [];
  for (let flat = 0; flat < total; flat++) {
    let rem = flat;
    const coords: Cell["coords"] = {};
    for (let d = dims.length - 1; d >= 0; d--) {
      const i = rem % ds.size[d];
      rem = Math.floor(rem / ds.size[d]);
      const code = codes[d][i];
      coords[dims[d]] = { code, label: labelOf(ds, dims[d], code) };
    }
    const v = values[flat];
    const status = ds.status?.[String(flat)];
    out.push({ coords, value: typeof v === "number" ? v : null, ...(status ? { status } : {}) });
  }
  return out;
}

/** The one cell at these coordinates (dimensions with a single value may be left out). */
export function findCell(cells: Cell[], where: Record<string, string>): Cell | undefined {
  return cells.find((c) => Object.entries(where).every(([dim, code]) => c.coords[dim]?.code === code));
}

/** The content variable's unit text for a code ("procent", "antal", "tusental"), if given. */
export function unitOf(ds: JsonStat, contentsCode: string): string {
  const metric = ds.role?.metric?.[0] ?? "ContentsCode";
  return ds.dimension[metric]?.category.unit?.[contentsCode]?.base ?? "";
}
