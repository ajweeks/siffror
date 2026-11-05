import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/spend → what every stored run has cost (see spendSummary in lib/db.ts). */
export async function GET() {
  return Response.json(sdb.spendSummary({ excludeTexts: isReadOnly() }));
}
