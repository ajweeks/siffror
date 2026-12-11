import { jsonError } from "litmus/lib/api";
import { isSpeechId, isTextId } from "@/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { presentRows } from "@/lib/version";
import { getSpeech } from "@/lib/riksdag";
import { isPublicSpeech } from "@/lib/types";
import { excerpt, showsWhole } from "@/lib/excerpt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const contestsOf = (latest: { evidence: { claim: { claimId: string } }[] } | null) => sdb.contestCounts((latest?.evidence ?? []).map((e) => e.claim.claimId));

/** GET /api/siffror/speeches/:id → the speech, its newest run with evidence, and any human labels. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const speech = isSpeechId(id) ? getSpeech(id) : isTextId(id) ? sdb.getText(id) : null;
  // Texts marked private (notes, drafts) never reach the published (read-only) site.
  if (!speech || (isReadOnly() && !isPublicSpeech(speech))) return jsonError("Anförandet finns inte.", 404);
  const stored = sdb.latestRun(speech.id);
  let latest = stored ? { ...stored, evidence: presentRows(stored.evidence.map((evidence) => ({ evidence })), isReadOnly()).map((r) => r.evidence) } : null;
  const labels = latest ? sdb.labelsFor(latest.evidence.map((e) => e.claim.claimId)) : [];
  // A debate article belongs to its paper and writer: the published site quotes only the checked
  // sentences, with a link to the original. Riksdag speeches and posts are shown whole (showsWhole).
  if (isReadOnly() && !showsWhole(speech)) {
    const ex = excerpt(speech.text, (latest?.evidence ?? []).map((e) => [e.claim.charStart, e.claim.charEnd]));
    latest = latest && {
      ...latest,
      evidence: latest.evidence.map((e) => {
        const [charStart, charEnd] = ex.move(e.claim.charStart, e.claim.charEnd) ?? [-1, -1];
        return { ...e, claim: { ...e.claim, charStart, charEnd } };
      }),
    };
    return Response.json({ speech: { ...speech, text: ex.text, excerpt: true }, latest, labels, contests: contestsOf(latest), runs: sdb.listRuns(speech.id) });
  }
  return Response.json({ speech, latest, labels, contests: contestsOf(latest), runs: sdb.listRuns(speech.id) });
}
