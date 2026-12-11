import { API_NOTE_SV, searchAll } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/search?q=&limit= → people, texts and statements, with the filters read from the query. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return cors(Response.json({ note: API_NOTE_SV, ...searchAll((p.get("q") ?? "").slice(0, 300), Number(p.get("limit")) || undefined) }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
