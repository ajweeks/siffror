import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { allowClient, DAILY_CAP, isAdmin, isFeedbackStatus, parseFeedback } from "@/lib/feedback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/feedback: a reader's report. Allowed in read-only mode too (see lib/feedback.ts). */
export async function POST(req: Request) {
  try {
    const parsed = parseFeedback(await readJson(req, 16 * 1024));
    if (!parsed) return Response.json({ ok: true });
    if (!allowClient(req)) return jsonError("Du har skickat flera synpunkter på kort tid. Försök igen om en stund.", 429);
    if (sdb.feedbackSince(Date.now() - 24 * 3600_000) >= DAILY_CAP) return jsonError("Vi tar inte emot fler synpunkter i dag. Försök igen i morgon.", 429);
    sdb.saveFeedback(parsed);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}

/** GET /api/feedback: every report, newest first. Local mode, or the admin token when published. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return jsonError("Ingen behörighet.", 403);
  return Response.json({ feedback: sdb.listFeedback() });
}

/** PATCH /api/feedback `{ id, status }`: mark a report handled or dismissed. */
export async function PATCH(req: Request) {
  if (!isAdmin(req)) return jsonError("Ingen behörighet.", 403);
  try {
    const body = await readJson(req, 4 * 1024);
    if (typeof body.id !== "string" || !isFeedbackStatus(body.status)) throw new BadRequest("Ogiltig ändring.");
    if (!sdb.setFeedbackStatus(body.id, body.status)) return jsonError("Synpunkten finns inte.", 404);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}
