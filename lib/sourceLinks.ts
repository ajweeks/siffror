// Links from a verdict to its source, built from the stored evidence so older runs get them too.
// Pure: used by the SCB adapter on the server and by the cards in the browser.

import type { Computation } from "./types";

/** SCB's table page. The classic statistikdatabasen.scb.se/pxweb URLs no longer open v2 table ids. */
export const scbTableUrl = (table: string) => `https://statistikdatabasen2.scb.se/sv/table/${encodeURIComponent(table)}`;

/**
 * SCB's own API rendering exactly the cells the verdict used, as an HTML table: every
 * dimension with the codes of the used cells. Null when there are no cells (nothing to show).
 */
export function scbDataUrl(table: string, cells: Computation["cells"]): string | null {
  if (!cells.length) return null;
  const byVar = new Map<string, Set<string>>();
  for (const c of cells) for (const [v, { code }] of Object.entries(c.coords)) (byVar.get(v) ?? byVar.set(v, new Set()).get(v)!).add(code);
  const params = new URLSearchParams({ lang: "sv", outputFormat: "html" });
  for (const [v, codes] of byVar) params.set(`valueCodes[${v}]`, [...codes].join(","));
  return `https://statistikdatabasen.scb.se/api/v2/tables/${encodeURIComponent(table)}/data?${params}`;
}

/** The links a card shows: the table's page and, where the source allows, the exact figures. */
export function sourceLinks(c: Computation): { table: string; data: string | null } {
  const table = c.tableId.replace(/^[a-z]+:/, "");
  if (c.sourceId === "scb") return { table: scbTableUrl(table), data: scbDataUrl(table, c.cells) };
  return { table: c.tableUrl, data: null };
}
