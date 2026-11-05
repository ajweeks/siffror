"use client";

import { verdictClass, verdictLabel } from "@/lib/ui";
import type { Evidence } from "@/lib/types";

/** The verdict as a coloured pill; pending stages pulse. */
export function VerdictPill({ ev, small }: { ev: Pick<Evidence, "stage" | "verdict" | "stale">; small?: boolean }) {
  const pending = ev.stage !== "done" && ev.stage !== "error";
  return <span className={`pill ${verdictClass(ev)}${pending ? " is-pending" : ""}${small ? " pill--small" : ""}`}>{verdictLabel(ev.verdict, ev.stage)}</span>;
}

/** Verdict counts as a compact row of coloured chips. */
export function VerdictCounts({ counts, order }: { counts: Record<string, number>; order: string[] }) {
  return (
    <span className="counts">
      {order
        .filter((v) => counts[v])
        .map((v) => (
          <span key={v} className={`pill pill--small v-${v}`}>
            {counts[v]} {verdictLabel(v).toLowerCase()}
          </span>
        ))}
    </span>
  );
}
