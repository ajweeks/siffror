// Readers' requests to check a text: a link to a debate article, a post, a press release or a
// recorded debate. Like reader reports (lib/feedback.ts), a request is a write the published site
// allows, so it is bounded: a honeypot, size limits, a per-client limit and a daily cap. Nothing is
// fetched or checked when a request arrives; the maintainer approves it, and the check runs locally
// with the maintainer's keys. The public list shows a request's address only once it is approved,
// so the site can't be used to publish arbitrary links.

import { BadRequest } from "litmus/lib/api";
import type { CheckRequest } from "./db";
import { clientLimiter } from "./feedback";
import { REQUEST_KINDS, REQUEST_STATUSES, type RequestStatus } from "./requestLabels";

export { REQUEST_KINDS, REQUEST_STATUS_LABEL } from "./requestLabels";

export const allowRequestClient = clientLimiter({ count: 5, windowMs: 60 * 60_000 });
export const REQUEST_DAILY_CAP = 200;


/** What a valid request carries, or null when the honeypot was filled (a bot: accept silently, store nothing). */
export function parseRequest(body: Record<string, unknown>): Pick<CheckRequest, "url" | "kind" | "speaker" | "note"> | null {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if (str(body.website, 200)) return null;
  const url = str(body.url, 1001);
  if (!/^https?:\/\/[^\s<>"]+$/i.test(url) || url.length > 1000) throw new BadRequest("Ange en giltig länk som börjar med http:// eller https://.");
  try {
    new URL(url);
  } catch {
    throw new BadRequest("Ange en giltig länk som börjar med http:// eller https://.");
  }
  const kind = str(body.kind, 30);
  if (!(REQUEST_KINDS as string[]).includes(kind)) throw new BadRequest("Välj vad det är för text.");
  const note = str(body.note, 2001);
  if (note.length > 2000) throw new BadRequest("Kommentaren får vara högst 2 000 tecken.");
  return { url, kind, speaker: str(body.speaker, 120), note };
}

export const isRequestStatus = (v: unknown): v is RequestStatus => typeof v === "string" && (REQUEST_STATUSES as readonly string[]).includes(v);

/** A request as the public list shows it: the link only once approved, never the reader's note. */
export function publicRequest(r: CheckRequest) {
  const shown = r.status === "godkänd" || r.status === "kontrollerad";
  let host = "";
  try {
    host = new URL(r.url).hostname.replace(/^www\./, "");
  } catch {
    // Left empty.
  }
  return { id: r.id, status: r.status, kind: r.kind, host, url: shown ? r.url : null, speaker: shown ? r.speaker : "", reason: r.reason, textIds: r.status === "kontrollerad" ? r.textIds : [], createdAt: r.createdAt };
}
