import { jsonError } from "litmus/lib/api";
import { isSpeechId, isTextId } from "@/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { presentRows } from "@/lib/version";
import { getSpeech } from "@/lib/riksdag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/siffror/speeches/:id → the speech, its newest run with evidence, and any human labels. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const speech = isSpeechId(id) ? getSpeech(id) : isTextId(id) && !isReadOnly() ? sdb.getText(id) : null;
  if (!speech) return jsonError("Anförandet finns inte.", 404);
  const stored = sdb.latestRun(speech.id);
  const latest = stored ? { ...stored, evidence: presentRows(stored.evidence.map((evidence) => ({ evidence })), isReadOnly()).map((r) => r.evidence) } : null;
  const labels = latest ? sdb.labelsFor(latest.evidence.map((e) => e.claim.claimId)) : [];
  return Response.json({ speech, latest, labels, runs: sdb.listRuns(speech.id) });
}
