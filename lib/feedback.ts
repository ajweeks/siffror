// Readers' reports that a verdict is wrong, or that something else is. This is the one write the
// published (read-only) site allows, so it is bounded: a honeypot field, size limits, a per-client
// rate limit kept only in memory (the address itself is never stored) and a daily cap overall.
// Reading the reports needs local mode, or SIFFROR_ADMIN_TOKEN on the published site.

import crypto from "node:crypto";
import { BadRequest } from "litmus/lib/api";
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, type Feedback, type FeedbackKind, type FeedbackStatus } from "./db";
import { isReadOnly } from "./mode";

export const MAX_MESSAGE = 3000;
const PER_CLIENT = { count: 5, windowMs: 10 * 60_000 };
export const DAILY_CAP = 300;

export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = {
  fel_bedömning: "Bedömningen är fel",
  fel_tolkning: "Citatet eller siffran är feltolkad",
  fel_i_verktyget: "Något fungerar inte",
  annat: "Annat",
};

export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = { ny: "Ny", åtgärdad: "Åtgärdad", avfärdad: "Avfärdad" };

/** What a valid report carries, or null when the honeypot was filled (a bot: accept silently, store nothing). */
export function parseFeedback(body: Record<string, unknown>): Omit<Feedback, "id" | "status" | "createdAt"> | null {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if (str(body.website, 200)) return null;
  const kind = str(body.kind, 40);
  if (!(FEEDBACK_KINDS as readonly string[]).includes(kind)) throw new BadRequest("Välj vad det gäller.");
  const raw = typeof body.message === "string" ? body.message.trim() : "";
  if (raw.length < 10) throw new BadRequest("Beskriv gärna lite mer (minst tio tecken).");
  if (raw.length > MAX_MESSAGE) throw new BadRequest(`Högst ${MAX_MESSAGE.toLocaleString("sv-SE")} tecken.`);
  const claimId = str(body.claimId, 40);
  const speechId = str(body.speechId, 40);
  return {
    kind: kind as FeedbackKind,
    message: raw,
    contact: str(body.contact, 200),
    claimId: /^c_[a-f0-9]{16}$/.test(claimId) ? claimId : null,
    speechId: /^[A-Za-z0-9_-]{3,40}$/.test(speechId) ? speechId : null,
    pageUrl: str(body.pageUrl, 500),
  };
}

export const isFeedbackStatus = (v: unknown): v is FeedbackStatus => typeof v === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(v);

// Per-client limit. Keys are salted hashes of the client address, held in memory only.
const SALT = crypto.randomBytes(16).toString("hex");

function clientKey(req: Request): string {
  // Behind the Cloudflare tunnel CF-Connecting-IP is the visitor; the first X-Forwarded-For entry
  // is whatever the client sent, so it only counts when there is no tunnel in front.
  const ip =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "okänd";
  return crypto.createHash("sha256").update(SALT + ip).digest("hex").slice(0, 32);
}

/** A per-client limit of `count` writes per `windowMs`; returns true when this client may write now (and records it). */
export function clientLimiter(limit: { count: number; windowMs: number }) {
  const recent = new Map<string, number[]>();
  return (req: Request, now = Date.now()): boolean => {
    const key = clientKey(req);
    const times = (recent.get(key) ?? []).filter((t) => t > now - limit.windowMs);
    if (times.length >= limit.count) {
      recent.set(key, times);
      return false;
    }
    times.push(now);
    recent.set(key, times);
    // Keep the map from growing without bound.
    if (recent.size > 10_000) for (const [k, v] of recent) if (!v.some((t) => t > now - limit.windowMs)) recent.delete(k);
    return true;
  };
}

/** True when this client may send another report now (and records it). */
export const allowClient = clientLimiter(PER_CLIENT);

/** Locally anyone may read reports; on the published site only with the admin token. */
export function isAdmin(req: Request): boolean {
  if (!isReadOnly()) return true;
  const token = process.env.SIFFROR_ADMIN_TOKEN ?? "";
  const sent = req.headers.get("x-admin-token") ?? "";
  if (token.length < 16 || sent.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(token));
}
