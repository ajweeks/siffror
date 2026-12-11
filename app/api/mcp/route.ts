import { cors } from "@/lib/cors";
import { handleRpc } from "@/lib/mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/mcp: MCP over streamable HTTP, stateless, JSON responses (lib/mcp.ts). */
export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 64 * 1024) return cors(Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413 }));
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return cors(Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 }));
  }
  const out = Array.isArray(body) ? body.slice(0, 20).map(handleRpc).filter(Boolean) : handleRpc(body);
  if (out === null || (Array.isArray(out) && !out.length)) return cors(new Response(null, { status: 202 }));
  return cors(Response.json(out));
}

/** No server-initiated stream. */
export const GET = () => cors(new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } }));
export const OPTIONS = () => cors(new Response(null, { status: 204 }));
