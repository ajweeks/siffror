import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { isAdmin } from "@/lib/feedback";
import { isRequestStatus } from "@/lib/requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PATCH /api/requests/:id `{ status?, reason?, textIds? }`: the maintainer approves, declines or closes a request. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return jsonError("Ingen behörighet.", 403);
  const { id } = await ctx.params;
  try {
    const body = await readJson(req, 8 * 1024);
    const patch: Parameters<typeof sdb.updateRequest>[1] = {};
    if (body.status !== undefined) {
      if (!isRequestStatus(body.status)) throw new BadRequest("Ogiltig status.");
      patch.status = body.status;
    }
    if (typeof body.reason === "string") patch.reason = body.reason.trim().slice(0, 500);
    if (Array.isArray(body.textIds)) patch.textIds = body.textIds.filter((x): x is string => typeof x === "string" && /^txt_[a-f0-9]{16}$/.test(x)).slice(0, 200);
    if (!sdb.updateRequest(id, patch)) return jsonError("Förfrågan finns inte.", 404);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}
