import { jsonError } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { excerpt } from "@/lib/excerpt";
import { isReadOnly } from "@/lib/mode";
import { isDebateId } from "@/lib/transcript";
import { isPublicSpeech } from "@/lib/types";
import { presentRows } from "@/lib/version";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/debates/:id → the debate's turns, each with its newest run's evidence. On the published
 * site a turn's text is only the sentences holding a checked statement (lib/excerpt.ts).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isDebateId(id)) return jsonError("Debatten finns inte.", 404);
  const ro = isReadOnly();
  const turns = sdb.debateTurns(id).filter((t) => !ro || isPublicSpeech(t));
  if (!turns.length) return Response.json({ error: "Debatten finns inte." }, { status: 404 });
  const out = turns.map((t) => {
    const latest = sdb.latestRun(t.id);
    const evidence = latest ? presentRows(latest.evidence.map((evidence) => ({ evidence })), ro).map((r) => r.evidence) : [];
    if (!ro) return { speech: t, evidence };
    const ex = excerpt(t.text, evidence.map((e) => [e.claim.charStart, e.claim.charEnd]));
    return {
      speech: { ...t, text: ex.text, excerpt: true },
      evidence: evidence.map((e) => {
        const [charStart, charEnd] = ex.move(e.claim.charStart, e.claim.charEnd) ?? [-1, -1];
        return { ...e, claim: { ...e.claim, charStart, charEnd } };
      }),
    };
  });
  const first = turns[0];
  return Response.json({ debate: { id, title: first.heading, outlet: first.source?.outlet ?? "", date: first.date, url: first.url }, turns: out, contests: sdb.contestCounts(out.flatMap((t) => t.evidence.map((e) => e.claim.claimId))) });
}
