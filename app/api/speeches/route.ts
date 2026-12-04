import * as sdb from "@/lib/db";
import { isReadOnly } from "@/lib/mode";
import { matchesFilter, PARTIES, searchSpeeches, type SpeechFilter } from "@/lib/riksdag";
import { isPublicSpeech } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/speeches?q=&parties=S,M&from=&to=&checked=1&limit= → speeches without their text,
 * newest first. `party` (one) and `date` (a prefix) still work for old links.
 */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const parties = [...(p.get("parties") ?? "").split(","), p.get("party") ?? ""].filter((x) => PARTIES.includes(x));
  const date = (p.get("date") ?? "").slice(0, 10);
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";
  const limit = Math.min(200, Math.max(1, Number(p.get("limit")) || 60));
  const checked = sdb.checkedSummary();
  // Applied inside the search, so "only checked" finds checked speeches beyond the first page.
  const onlyChecked = p.get("checked") === "1";
  const filter: SpeechFilter = {
    q: (p.get("q") ?? "").slice(0, 200),
    parties,
    date: /^[\d-]*$/.test(date) && date ? date : undefined,
    from: ISO_DATE.test(from) ? from : undefined,
    to: ISO_DATE.test(to) ? to : undefined,
    where: onlyChecked ? (s) => checked.has(s.id) : undefined,
    limit,
  };
  // Other texts (debate articles, press releases) sit in the same list, marked by their kind;
  // private ones only locally.
  const texts = sdb.listTexts().filter((t) => (!isReadOnly() || isPublicSpeech(t)) && matchesFilter(t, filter));
  const speeches = [...searchSpeeches(filter), ...texts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  const out = speeches.map(({ text, ...rest }) => ({ ...rest, chars: text.length, checked: checked.get(rest.id) ?? null }));
  const hidden = isReadOnly() ? sdb.privateTextIds() : new Set<string>();
  const checkedCount = [...checked.keys()].filter((id) => !hidden.has(id)).length;
  return Response.json({ speeches: out, checkedCount });
}
