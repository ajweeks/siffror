import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import { parseLabel } from "@/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly, READ_ONLY_MESSAGE } from "@/lib/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/siffror/labels: record a human verdict for a claim (one per labeller). */
export async function POST(req: Request) {
  if (isReadOnly()) return jsonError(READ_ONLY_MESSAGE, 403);
  try {
    const label = parseLabel(await readJson(req, 64 * 1024));
    sdb.saveLabel(label);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}
