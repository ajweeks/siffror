// SQLite storage for the Riksdag checker, in its own file (data/siffror.db) so the litmus claims
// cache stays untouched. Runs and their evidence bundles are kept whole as JSON; the columns
// beside them exist for listing and filtering. Human labels for the gold set live here too.

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";
import type { Evidence, Speech, TextSource } from "./types";
import { isPublicSpeech } from "./types";
import type { LlmUsage } from "./llm";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS texts (
  id TEXT PRIMARY KEY,
  speech_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  speech_id TEXT NOT NULL,
  extractor_model TEXT NOT NULL,
  planner_model TEXT NOT NULL,
  usage_json TEXT NOT NULL,
  ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_speech ON runs(speech_id, created_at);
CREATE TABLE IF NOT EXISTS evidence (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL,
  speech_id TEXT NOT NULL,
  verdict TEXT,
  error_type TEXT,
  topic TEXT NOT NULL,
  eligible INTEGER NOT NULL,
  table_id TEXT,
  json TEXT NOT NULL,
  PRIMARY KEY (run_id, claim_id)
);
CREATE INDEX IF NOT EXISTS evidence_claim ON evidence(claim_id);
CREATE TABLE IF NOT EXISTS labels (
  claim_id TEXT NOT NULL,
  labeller TEXT NOT NULL,
  verdict TEXT NOT NULL,
  error_type TEXT,
  rationale TEXT NOT NULL,
  evidence_url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (claim_id, labeller)
);
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  claim_id TEXT,
  speech_id TEXT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  contact TEXT NOT NULL,
  page_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ny',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_created ON feedback(created_at);
CREATE INDEX IF NOT EXISTS feedback_claim ON feedback(claim_id);
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  kind TEXT NOT NULL,
  speaker TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ny',
  reason TEXT NOT NULL DEFAULT '',
  text_ids TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS requests_created ON requests(created_at);
CREATE TABLE IF NOT EXISTS spend_archive (
  id TEXT PRIMARY KEY,
  note TEXT NOT NULL,
  cost_usd REAL NOT NULL,
  runs INTEGER NOT NULL,
  claims INTEGER NOT NULL,
  first_run_at INTEGER,
  archived_at INTEGER NOT NULL
);
`;

let db: Database.Database | null = null;

function getDb(): Database.Database {
  if (db) return db;
  const file = process.env.SIFFROR_DB_PATH || path.join(dataDir(), "siffror.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

/** Keep a pasted text so its claims can be reopened later. */
export function saveText(speech: Speech) {
  getDb().prepare("INSERT OR REPLACE INTO texts (id, speech_json, created_at) VALUES (?, ?, ?)").run(speech.id, JSON.stringify(speech), Date.now());
}

/** Every saved text (debate articles, press releases, pasted notes), newest first. */
export function listTexts(): Speech[] {
  const rows = getDb().prepare("SELECT speech_json FROM texts ORDER BY created_at DESC").all() as { speech_json: string }[];
  return rows.map((r) => JSON.parse(r.speech_json) as Speech);
}

/** Ids of saved texts the public site may not show: private ones, and older texts saved without a kind. */
export function privateTextIds(): Set<string> {
  return new Set(listTexts().filter((t) => !isPublicSpeech(t)).map((t) => t.id));
}

export function getText(id: string): Speech | null {
  const row = getDb().prepare("SELECT speech_json FROM texts WHERE id = ?").get(id) as { speech_json: string } | undefined;
  return row ? (JSON.parse(row.speech_json) as Speech) : null;
}

export interface RunRow {
  id: string;
  speechId: string;
  extractorModel: string;
  plannerModel: string;
  usage: LlmUsage;
  ms: number;
  createdAt: number;
}

export function createRun(r: Omit<RunRow, "id" | "createdAt" | "usage" | "ms">): RunRow {
  const run: RunRow = { ...r, id: newId("run"), usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, ms: 0, createdAt: Date.now() };
  getDb()
    .prepare("INSERT INTO runs (id, speech_id, extractor_model, planner_model, usage_json, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(run.id, run.speechId, run.extractorModel, run.plannerModel, JSON.stringify(run.usage), 0, run.createdAt);
  return run;
}

export function finishRun(id: string, usage: LlmUsage, ms: number) {
  getDb().prepare("UPDATE runs SET usage_json = ?, ms = ? WHERE id = ?").run(JSON.stringify(usage), ms, id);
}

export interface SpendSummary {
  /** Everything spent, including runs since deleted (see `archived`). */
  costUsd: number;
  runs: number;
  claims: number;
  /** The part of the totals above from runs that were deleted, kept so the total never shrinks. */
  archived: { costUsd: number; runs: number; claims: number };
  /** Runs whose stored total couldn't be trusted, so their claims' costs were summed instead. */
  estimatedRuns: number;
  firstRunAt: number | null;
}

/**
 * What every stored run has cost. A finished run's usage is its total. A run with ms = 0 never
 * finished, or comes from an old pilot that stored the whole pilot's cost on every run, so its
 * claims' own costs are summed instead (that misses the extraction cost, a small share).
 */
export function spendSummary(opts: { excludeTexts?: boolean } = {}): SpendSummary {
  const where = opts.excludeTexts ? "WHERE r.speech_id NOT LIKE 'txt\\_%' ESCAPE '\\'" : "";
  const row = getDb()
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN r.ms > 0 THEN json_extract(r.usage_json, '$.costUsd')
                           ELSE (SELECT COALESCE(SUM(json_extract(e.json, '$.cost.costUsd')), 0) FROM evidence e WHERE e.run_id = r.id) END), 0) AS cost,
         COUNT(*) AS runs,
         SUM(CASE WHEN r.ms > 0 THEN 0 ELSE 1 END) AS estimated,
         MIN(r.created_at) AS first,
         (SELECT COUNT(*) FROM evidence e JOIN runs r2 ON r2.id = e.run_id ${where.replace(/r\./g, "r2.")}) AS claims
       FROM runs r ${where}`,
    )
    .get() as { cost: number; runs: number; estimated: number | null; first: number | null; claims: number };
  const arch = getDb().prepare("SELECT COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(runs), 0) AS runs, COALESCE(SUM(claims), 0) AS claims, MIN(first_run_at) AS first FROM spend_archive").get() as {
    cost: number;
    runs: number;
    claims: number;
    first: number | null;
  };
  const firsts = [row.first, arch.first].filter((x): x is number => x !== null);
  return {
    costUsd: row.cost + arch.cost,
    runs: row.runs + arch.runs,
    claims: row.claims + arch.claims,
    archived: { costUsd: arch.cost, runs: arch.runs, claims: arch.claims },
    estimatedRuns: row.estimated ?? 0,
    firstRunAt: firsts.length ? Math.min(...firsts) : null,
  };
}

/**
 * Record spending no run holds, so the total stays whole: deleted runs, and model calls that changed
 * no verdict (a contradiction search that found no pair). Pass runs: 0 for the latter.
 */
export function archiveSpend(note: string, s: { costUsd: number; runs: number; claims: number; firstRunAt: number | null }) {
  getDb()
    .prepare("INSERT INTO spend_archive (id, note, cost_usd, runs, claims, first_run_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(newId("arch"), note, s.costUsd, s.runs, s.claims, s.firstRunAt, Date.now());
}

export function saveEvidence(runId: string, ev: Evidence) {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO evidence (run_id, claim_id, speech_id, verdict, error_type, topic, eligible, table_id, json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(runId, ev.claim.claimId, ev.claim.speechId, ev.verdict, ev.comparison?.errorType ?? null, ev.claim.topic, ev.claim.eligible ? 1 : 0, ev.query?.tableId ?? null, JSON.stringify({ ...ev, stale: undefined }));
}

const toRun = (r: Record<string, unknown>): RunRow => ({
  id: r.id as string,
  speechId: r.speech_id as string,
  extractorModel: r.extractor_model as string,
  plannerModel: r.planner_model as string,
  usage: JSON.parse(r.usage_json as string) as LlmUsage,
  ms: r.ms as number,
  createdAt: r.created_at as number,
});

export function listRuns(speechId: string): RunRow[] {
  return (getDb().prepare("SELECT * FROM runs WHERE speech_id = ? ORDER BY created_at DESC").all(speechId) as Record<string, unknown>[]).map(toRun);
}

export function getRun(id: string): RunRow | null {
  const r = getDb().prepare("SELECT * FROM runs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return r ? toRun(r) : null;
}

export function runEvidence(runId: string): Evidence[] {
  return (getDb().prepare("SELECT json FROM evidence WHERE run_id = ?").all(runId) as { json: string }[]).map((r) => JSON.parse(r.json) as Evidence);
}

/** The newest run for a speech, with its evidence, if any. */
export function latestRun(speechId: string): { run: RunRow; evidence: Evidence[] } | null {
  const run = listRuns(speechId)[0];
  return run ? { run, evidence: runEvidence(run.id) } : null;
}

export interface Label {
  claimId: string;
  labeller: string;
  verdict: string;
  errorType: string | null;
  rationale: string;
  evidenceUrl: string;
  createdAt: number;
}

/** One reviewer per deployment is enough; the field exists so a second labeller can be added for the gold set. */
export const DEFAULT_LABELLER = "granskare";

export function saveLabel(l: Omit<Label, "createdAt">) {
  getDb()
    .prepare("INSERT OR REPLACE INTO labels (claim_id, labeller, verdict, error_type, rationale, evidence_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(l.claimId, l.labeller, l.verdict, l.errorType, l.rationale, l.evidenceUrl, Date.now());
}

export function labelsFor(claimIds: string[]): Label[] {
  if (!claimIds.length) return [];
  const rows = getDb()
    .prepare(`SELECT * FROM labels WHERE claim_id IN (${claimIds.map(() => "?").join(",")})`)
    .all(...claimIds) as Record<string, unknown>[];
  return rows.map((r) => ({
    claimId: r.claim_id as string,
    labeller: r.labeller as string,
    verdict: r.verdict as string,
    errorType: (r.error_type as string | null) ?? null,
    rationale: r.rationale as string,
    evidenceUrl: r.evidence_url as string,
    createdAt: r.created_at as number,
  }));
}

export function allLabels(): Label[] {
  return (getDb().prepare("SELECT * FROM labels ORDER BY created_at").all() as Record<string, unknown>[]).map((r) => ({
    claimId: r.claim_id as string,
    labeller: r.labeller as string,
    verdict: r.verdict as string,
    errorType: (r.error_type as string | null) ?? null,
    rationale: r.rationale as string,
    evidenceUrl: r.evidence_url as string,
    createdAt: r.created_at as number,
  }));
}

/** The newest evidence bundle stored for a claim, across runs. */
export function latestEvidenceFor(claimId: string): Evidence | null {
  const row = getDb()
    .prepare("SELECT e.json AS json FROM evidence e JOIN runs r ON r.id = e.run_id WHERE e.claim_id = ? ORDER BY r.created_at DESC LIMIT 1")
    .get(claimId) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as Evidence) : null;
}

/** For the speech list: the newest run of each speech with its verdict counts. */
export function checkedSummary(): Map<string, { runId: string; createdAt: number; counts: Record<string, number> }> {
  const rows = getDb()
    .prepare(
      `SELECT r.speech_id AS speech_id, r.id AS run_id, r.created_at AS created_at, e.verdict AS verdict, COUNT(*) AS n
       FROM runs r
       JOIN (SELECT speech_id, MAX(created_at) AS t FROM runs GROUP BY speech_id) latest ON latest.speech_id = r.speech_id AND latest.t = r.created_at
       LEFT JOIN evidence e ON e.run_id = r.id
       GROUP BY r.speech_id, e.verdict`,
    )
    .all() as { speech_id: string; run_id: string; created_at: number; verdict: string | null; n: number }[];
  const out = new Map<string, { runId: string; createdAt: number; counts: Record<string, number> }>();
  for (const r of rows) {
    const entry = out.get(r.speech_id) ?? { runId: r.run_id, createdAt: r.created_at, counts: {} };
    if (r.verdict) entry.counts[r.verdict] = r.n;
    out.set(r.speech_id, entry);
  }
  return out;
}

export interface ClaimListFilter {
  verdict?: string;
  topic?: string;
  party?: string;
  basis?: string;
  speechId?: string;
  limit?: number;
}

/** Every claim's newest evidence (one per claim id), newest runs first, with the speech's party and speaker. */
export function listAllEvidence(f: ClaimListFilter = {}): { evidence: Evidence; runCreatedAt: number; party: string; speaker: string; date: string; heading: string; url: string }[] {
  const rows = getDb()
    .prepare(
      `SELECT e.json AS json, r.created_at AS created_at, e.speech_id AS speech_id
       FROM evidence e
       JOIN runs r ON r.id = e.run_id
       JOIN (SELECT e2.claim_id AS claim_id, MAX(r2.created_at) AS t FROM evidence e2 JOIN runs r2 ON r2.id = e2.run_id GROUP BY e2.claim_id) latest
         ON latest.claim_id = e.claim_id AND latest.t = r.created_at
       ${f.speechId ? "WHERE e.speech_id = @speechId" : ""}
       ORDER BY r.created_at DESC
       LIMIT @limit`,
    )
    .all({ speechId: f.speechId ?? "", limit: f.limit ?? 5000 }) as { json: string; created_at: number; speech_id: string }[];
  const out: ReturnType<typeof listAllEvidence> = [];
  for (const r of rows) {
    const ev = JSON.parse(r.json) as Evidence;
    if (f.verdict && (ev.verdict ?? "ingen") !== f.verdict) continue;
    if (f.topic && ev.claim.topic !== f.topic) continue;
    if (f.basis && (ev.basis ?? "ingen") !== f.basis) continue;
    const meta = speechMeta(r.speech_id);
    if (f.party && meta.party !== f.party) continue;
    out.push({ evidence: ev, runCreatedAt: r.created_at, ...meta });
  }
  return out;
}

/** Speaker, party and heading for a speech id, from the ingest file or a saved text. */
export function speechMeta(speechId: string): { party: string; speaker: string; date: string; heading: string; url: string; source?: TextSource } {
  const s = getSpeechAny(speechId);
  return s ? { party: s.party, speaker: s.speaker, date: s.date, heading: s.heading, url: s.url, ...(s.source ? { source: s.source } : {}) } : { party: "", speaker: "", date: "", heading: "", url: "" };
}

let speechLookup: ((id: string) => Speech | null) | null = null;
/** The riksdag module can't be imported here without a cycle at build time; it registers itself. */
export const setSpeechLookup = (fn: (id: string) => Speech | null) => (speechLookup = fn);
const getSpeechAny = (id: string): Speech | null => getText(id) ?? speechLookup?.(id) ?? null;

/**
 * Other speakers' claims about the same figure: first by the same table cell (exactly comparable),
 * then by the same quantity words and period (likely comparable). Excludes the claim itself and
 * other claims from the same speech.
 */
export function crossReferences(ev: Evidence, limit = 8): { evidence: Evidence; party: string; speaker: string; date: string; heading: string; url: string; match: "cell" | "quantity" }[] {
  const all = listAllEvidence({ limit: 20000 });
  const cellKey = (e: Evidence) => (e.query ? `${e.query.tableId}|${e.query.operation}|${JSON.stringify(e.query.selection)}` : null);
  const words = (t: string) =>
    new Set(
      t
        .toLowerCase()
        .split(/[^a-zåäö0-9–-]+/)
        .filter((w) => w.length > 3),
    );
  const mine = cellKey(ev);
  const myWords = words(`${ev.claim.quantitySv} ${ev.claim.populationSv}`);
  const myPeriod = ev.claim.periodSv;
  const out: ReturnType<typeof crossReferences> = [];
  for (const row of all) {
    const e = row.evidence;
    if (e.claim.claimId === ev.claim.claimId || e.claim.speechId === ev.claim.speechId) continue;
    let match: "cell" | "quantity" | null = null;
    if (mine && cellKey(e) === mine) match = "cell";
    else {
      const w = words(`${e.claim.quantitySv} ${e.claim.populationSv}`);
      const shared = [...myWords].filter((x) => w.has(x)).length;
      if (shared >= 2 && shared >= Math.min(myWords.size, w.size) * 0.6 && (e.claim.periodSv === myPeriod || e.claim.topic === ev.claim.topic)) match = "quantity";
    }
    if (match) out.push({ ...row, match });
  }
  out.sort((a, b) => (a.match === b.match ? 0 : a.match === "cell" ? -1 : 1));
  return out.slice(0, limit);
}

/** Verdict counts over the newest run of every speech, for the overview. */
export function verdictCounts(): Record<string, number> {
  const rows = getDb()
    .prepare(
      `SELECT e.verdict AS verdict, COUNT(*) AS n FROM evidence e
       JOIN (SELECT speech_id, MAX(created_at) AS t FROM runs GROUP BY speech_id) latest
         ON latest.speech_id = e.speech_id
       JOIN runs r ON r.id = e.run_id AND r.created_at = latest.t
       GROUP BY e.verdict`,
    )
    .all() as { verdict: string | null; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.verdict ?? "okänd", r.n]));
}

// ---------- feedback from readers ----------

export const FEEDBACK_KINDS = ["fel_bedömning", "fel_tolkning", "fel_i_verktyget", "annat"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_STATUSES = ["ny", "åtgärdad", "avfärdad"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export interface Feedback {
  id: string;
  claimId: string | null;
  speechId: string | null;
  kind: FeedbackKind;
  message: string;
  /** Optional, so the reader can be answered. Never shown outside the admin view. */
  contact: string;
  pageUrl: string;
  status: FeedbackStatus;
  createdAt: number;
}

export function saveFeedback(f: Omit<Feedback, "id" | "status" | "createdAt">): Feedback {
  const row: Feedback = { ...f, id: newId("fb"), status: "ny", createdAt: Date.now() };
  getDb()
    .prepare("INSERT INTO feedback (id, claim_id, speech_id, kind, message, contact, page_url, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, row.claimId, row.speechId, row.kind, row.message, row.contact, row.pageUrl, row.status, row.createdAt);
  return row;
}

export function feedbackSince(ms: number): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM feedback WHERE created_at >= ?").get(ms) as { n: number }).n;
}

export function listFeedback(limit = 500): Feedback[] {
  const rows = getDb().prepare("SELECT * FROM feedback ORDER BY created_at DESC LIMIT ?").all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    claimId: (r.claim_id as string | null) ?? null,
    speechId: (r.speech_id as string | null) ?? null,
    kind: r.kind as FeedbackKind,
    message: r.message as string,
    contact: r.contact as string,
    pageUrl: r.page_url as string,
    status: r.status as FeedbackStatus,
    createdAt: r.created_at as number,
  }));
}

export function setFeedbackStatus(id: string, status: FeedbackStatus): boolean {
  return getDb().prepare("UPDATE feedback SET status = ? WHERE id = ?").run(status, id).changes > 0;
}

/**
 * Readers' objections to each claim's verdict ("Bedömningen är fel", "feltolkad"), shown on the card
 * so a contested verdict is visible: open ones, and ones the maintainer has acted on or dismissed.
 * The messages themselves stay private (they may hold contact details).
 */
export function contestCounts(claimIds: string[]): Record<string, { open: number; fixed: number; dismissed: number }> {
  if (!claimIds.length) return {};
  const out: Record<string, { open: number; fixed: number; dismissed: number }> = {};
  for (let i = 0; i < claimIds.length; i += 500) {
    const ids = claimIds.slice(i, i + 500);
    const rows = getDb()
      .prepare(`SELECT claim_id, status, COUNT(*) AS n FROM feedback WHERE kind IN ('fel_bedömning', 'fel_tolkning') AND claim_id IN (${ids.map(() => "?").join(",")}) GROUP BY claim_id, status`)
      .all(...ids) as { claim_id: string; status: FeedbackStatus; n: number }[];
    for (const r of rows) {
      const c = (out[r.claim_id] ??= { open: 0, fixed: 0, dismissed: 0 });
      if (r.status === "ny") c.open += r.n;
      else if (r.status === "åtgärdad") c.fixed += r.n;
      else c.dismissed += r.n;
    }
  }
  return out;
}

// ---------- requests to check a text ----------

import type { RequestStatus } from "./requestLabels";

export interface CheckRequest {
  id: string;
  url: string;
  /** What the reader says it is (a TextKind other than "privat"). */
  kind: string;
  /** Who said it, as the reader put it. */
  speaker: string;
  note: string;
  status: RequestStatus;
  /** Why it was declined, or a note when checked; shown publicly. */
  reason: string;
  /** The texts the request became (one, or a debate's turns). */
  textIds: string[];
  createdAt: number;
  updatedAt: number;
}

const toRequest = (r: Record<string, unknown>): CheckRequest => ({
  id: r.id as string,
  url: r.url as string,
  kind: r.kind as string,
  speaker: r.speaker as string,
  note: r.note as string,
  status: r.status as RequestStatus,
  reason: r.reason as string,
  textIds: JSON.parse(r.text_ids as string) as string[],
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number,
});

export function saveRequest(r: Pick<CheckRequest, "url" | "kind" | "speaker" | "note">): CheckRequest {
  const now = Date.now();
  const row: CheckRequest = { ...r, id: newId("req"), status: "ny", reason: "", textIds: [], createdAt: now, updatedAt: now };
  getDb()
    .prepare("INSERT INTO requests (id, url, kind, speaker, note, status, reason, text_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, row.url, row.kind, row.speaker, row.note, row.status, row.reason, "[]", now, now);
  return row;
}

export function listRequests(limit = 500): CheckRequest[] {
  return (getDb().prepare("SELECT * FROM requests ORDER BY created_at DESC LIMIT ?").all(limit) as Record<string, unknown>[]).map(toRequest);
}

export function getRequest(id: string): CheckRequest | null {
  const r = getDb().prepare("SELECT * FROM requests WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return r ? toRequest(r) : null;
}

/** An open request for the same address, so a second reader's request doesn't queue it twice. */
export function openRequestFor(url: string): CheckRequest | null {
  const r = getDb().prepare("SELECT * FROM requests WHERE url = ? AND status IN ('ny', 'godkänd') ORDER BY created_at DESC LIMIT 1").get(url) as Record<string, unknown> | undefined;
  return r ? toRequest(r) : null;
}

export function requestsSince(ms: number): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM requests WHERE created_at >= ?").get(ms) as { n: number }).n;
}

export function updateRequest(id: string, patch: Partial<Pick<CheckRequest, "status" | "reason" | "textIds">>): boolean {
  const cur = getRequest(id);
  if (!cur) return false;
  const next = { ...cur, ...patch };
  return (
    getDb()
      .prepare("UPDATE requests SET status = ?, reason = ?, text_ids = ?, updated_at = ? WHERE id = ?")
      .run(next.status, next.reason, JSON.stringify(next.textIds), Date.now(), id).changes > 0
  );
}

// ---------- debates ----------

/** The turns of a transcribed debate, in order. */
export function debateTurns(debateId: string): Speech[] {
  return listTexts()
    .filter((t) => t.source?.debateId === debateId)
    .sort((a, b) => (a.source?.turn ?? 0) - (b.source?.turn ?? 0));
}
