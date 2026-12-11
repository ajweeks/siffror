import { API_NOTE_SV, personStats } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/people/:key → one politician's tallies and recent checked statements. */
export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const stats = /^[a-z0-9-]{1,80}$/.test(key) ? personStats(key) : null;
  if (!stats) return cors(Response.json({ error: "Ingen sådan person i registret." }, { status: 404 }));
  return cors(Response.json({ note: API_NOTE_SV, ...stats }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
