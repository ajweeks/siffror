import { API_NOTE_SV, searchFacts } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/facts?q=&limit= → verified facts with sources, best matches first. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return cors(Response.json({ note: API_NOTE_SV, facts: searchFacts((p.get("q") ?? "").slice(0, 300), Number(p.get("limit")) || undefined) }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
