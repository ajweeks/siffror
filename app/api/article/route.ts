import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import { fetchArticle } from "@/lib/article";
import { isReadOnly, READ_ONLY_MESSAGE } from "@/lib/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/article `{ url }` → the page's title, writers, outlet, date and text, to fill the check form. Local only. */
export async function POST(req: Request) {
  if (isReadOnly()) return jsonError(READ_ONLY_MESSAGE, 403);
  try {
    const body = await readJson(req, 4 * 1024);
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!/^https?:\/\/\S+$/i.test(url)) throw new BadRequest("Ange en länk som börjar med http:// eller https://.");
    return Response.json(await fetchArticle(url));
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    return jsonError(err instanceof Error ? err.message : String(err), 502);
  }
}
