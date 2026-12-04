import { jsonError } from "litmus/lib/api";
import { isSpeechId, isTextId } from "@/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { presentRows } from "@/lib/version";
import { getSpeech } from "@/lib/riksdag";
import { FULL_TEXT_KINDS, isPublicSpeech } from "@/lib/types";
import { excerpt } from "@/lib/excerpt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  // sentences, with a link to the original. Riksdag speeches, press releases and posts are shown whole.
  if (isReadOnly() && speech.source && !FULL_TEXT_KINDS.has(speech.source.kind)) {
    const ex = excerpt(speech.text, (latest?.evidence ?? []).map((e) => [e.claim.charStart, e.claim.charEnd]));
    latest = latest && {
      ...latest,
      evidence: latest.evidence.map((e) => {
        const [charStart, charEnd] = ex.move(e.claim.charStart, e.claim.charEnd) ?? [-1, -1];
        return { ...e, claim: { ...e.claim, charStart, charEnd } };
      }),
    };
    return Response.json({ speech: { ...speech, text: ex.text, excerpt: true }, latest, labels, runs: sdb.listRuns(speech.id) });
  }
  return Response.json({ speech, latest, labels, runs: sdb.listRuns(speech.id) });
}
