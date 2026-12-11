import { openApiDocument } from "@/lib/openapi";
import { cors } from "@/lib/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/openapi.json → the OpenAPI 3.1 description of the open API. */
export async function GET(req: Request) {
  return cors(Response.json(openApiDocument(process.env.SIFFROR_PUBLIC_URL || new URL(req.url).origin)));
}
