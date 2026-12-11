import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly, READ_ONLY_MESSAGE } from "@/lib/mode";
import { debateTexts, isPoliticianTurn, newDebateId, parseTranscript } from "@/lib/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TRANSCRIPT = 400_000;

/**
 * POST /api/debates `{ title, outlet, date, url, transcript, parties? }`: save a transcribed debate
 * as one text per turn. Returns the turns, marking those worth checking (a party's representative).
 * Checks are started separately per turn (POST /api/check `{ textId }`). Local only.
 */
export async function POST(req: Request) {
  if (isReadOnly()) return jsonError(READ_ONLY_MESSAGE, 403);
  try {
    const body = await readJson(req, MAX_TRANSCRIPT + 16 * 1024);
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const transcript = typeof body.transcript === "string" ? body.transcript : "";
    if (!transcript.trim()) throw new BadRequest("Ingen utskrift.");
    if (transcript.length > MAX_TRANSCRIPT) throw new BadRequest("Utskriften är för lång.");
    const title = str(body.title, 200);
    if (!title) throw new BadRequest("Ange debattens namn.");
    const date = str(body.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest("Ange datum (ÅÅÅÅ-MM-DD).");
    const url = str(body.url, 1000);
    if (url && !/^https?:\/\/\S+$/i.test(url)) throw new BadRequest("Länken måste börja med http:// eller https://.");
    const parties: Record<string, string> = {};
    if (body.parties && typeof body.parties === "object") for (const [k, v] of Object.entries(body.parties as Record<string, unknown>)) if (typeof v === "string") parties[k.trim()] = v.trim();
    const turns = parseTranscript(transcript, parties);
    if (turns.length < 2) throw new BadRequest("Hittade färre än två talarbyten. Varje inlägg ska börja med ”Namn (Parti):”.");
    const debateId = newDebateId();
    const texts = debateTexts(turns, { title, outlet: str(body.outlet, 120), date, url }, debateId, () => sdb.newId("txt"));
    for (const t of texts) sdb.saveText(t);
    return Response.json({ debateId, turns: texts.map((t) => ({ id: t.id, speaker: t.speaker, party: t.party, turn: t.source?.turn, chars: t.text.length, check: isPoliticianTurn(t) })) });
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }
}
