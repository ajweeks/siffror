import { API_NOTE_SV, people } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/people?party= → politicians with checked statements and their tallies. */
export async function GET(req: Request) {
  const party = new URL(req.url).searchParams.get("party") ?? undefined;
  return cors(Response.json({ note: API_NOTE_SV, people: people(party?.slice(0, 4)) }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
