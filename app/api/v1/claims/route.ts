import { API_NOTE_SV, searchClaims } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/claims?q=&party=&person=&verdict=&kind=&textKind=&from=&to=&limit= → checked statements, newest or best first. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const s = (k: string) => (p.get(k) ?? "").slice(0, 300) || undefined;
  return cors(Response.json({ note: API_NOTE_SV, claims: searchClaims({ q: s("q"), party: s("party"), person: s("person"), verdict: s("verdict"), kind: s("kind"), textKind: s("textKind"), from: s("from"), to: s("to"), limit: Number(p.get("limit")) || undefined }) }));
}
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
