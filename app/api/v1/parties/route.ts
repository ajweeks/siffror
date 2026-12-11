import { API_NOTE_SV, partyStats } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/parties → per-party tallies. */
export async function GET() {
  return cors(Response.json({ note: API_NOTE_SV, parties: partyStats() }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
