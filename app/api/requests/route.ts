import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { isAdmin } from "@/lib/feedback";
import { allowRequestClient, parseRequest, publicRequest, REQUEST_DAILY_CAP } from "@/lib/requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/requests `{ url, kind, speaker?, note? }`: a reader asks for a text to be checked.
 * Allowed in read-only mode too (see lib/requests.ts); nothing is fetched or run here.
 */
export async function POST(req: Request) {
  try {
    const parsed = parseRequest(await readJson(req, 16 * 1024));
    if (!parsed) return Response.json({ ok: true });
    const existing = sdb.openRequestFor(parsed.url);
    if (existing) return Response.json({ ok: true, id: existing.id, duplicate: true });
    if (!allowRequestClient(req)) return jsonError("Du har skickat flera förfrågningar på kort tid. Försök igen om en stund.", 429);
    if (sdb.requestsSince(Date.now() - 24 * 3600_000) >= REQUEST_DAILY_CAP) return jsonError("Vi tar inte emot fler förfrågningar i dag. Försök igen i morgon.", 429);
    const row = sdb.saveRequest(parsed);
    return Response.json({ ok: true, id: row.id });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}

/** GET /api/requests: the queue. The public sees links only once approved; the maintainer sees everything. */
export async function GET(req: Request) {
  const rows = sdb.listRequests();
  if (isAdmin(req)) return Response.json({ requests: rows, admin: true });
  return Response.json({ requests: rows.map(publicRequest), admin: false });
}
