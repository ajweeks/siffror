import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { presentRows } from "@/lib/version";
import "@/lib/riksdag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/claims?verdict=&topic=&party=&basis=&speech=&limit= → every claim's newest evidence with speech metadata. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const str = (k: string) => (p.get(k) ?? "").slice(0, 80) || undefined;
  const all = sdb.listAllEvidence({ verdict: str("verdict"), topic: str("topic"), party: str("party"), basis: str("basis"), speechId: str("speech"), limit: Math.min(5000, Number(p.get("limit")) || 2000) });
  // Texts marked private (notes, drafts) never reach the published (read-only) site.
  const hidden = isReadOnly() ? sdb.privateTextIds() : new Set<string>();
  const visible = all.filter((r) => !hidden.has(r.evidence.claim.speechId));
  const rows = presentRows(visible, isReadOnly());
  const labels = sdb.labelsFor(rows.map((r) => r.evidence.claim.claimId));
  return Response.json({ claims: rows, labels, contests: sdb.contestCounts(rows.map((r) => r.evidence.claim.claimId)), spend: sdb.spendSummary({ excludeTexts: isReadOnly() }) });
}
