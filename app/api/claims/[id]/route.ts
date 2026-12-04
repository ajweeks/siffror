import { jsonError } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { isStale, markStale, presentRows } from "@/lib/version";
import "@/lib/riksdag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/claims/:id → the claim's newest evidence, its labels and cross-references to other speakers' claims. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^c_[a-f0-9]{16}$/.test(id)) return jsonError("Ogiltigt claim-id.", 400);
  const evidence = sdb.latestEvidenceFor(id);
  const privateTexts = isReadOnly() ? sdb.privateTextIds() : new Set<string>();
  const hidden = (speechId: string) => privateTexts.has(speechId);
  if (!evidence || hidden(evidence.claim.speechId) || (isReadOnly() && isStale(evidence))) return jsonError("Påståendet finns inte.", 404);
  const related = presentRows(
    sdb.crossReferences(evidence).filter((r) => !hidden(r.evidence.claim.speechId)),
    isReadOnly(),
  );
  return Response.json({ evidence: markStale(evidence), meta: sdb.speechMeta(evidence.claim.speechId), labels: sdb.labelsFor([id]), related });
}
