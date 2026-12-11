// The public record: every checked statement with who said it and where, per-party and per-person
// tallies, and the facts the checks established. One place decides what is public, so the pages,
// the open API (/api/v1) and the MCP endpoint (/api/mcp) can't drift apart:
// - texts marked private never appear (always, not only in read-only mode, for the API);
// - stale verdicts (lib/version.ts) are left out;
// - a reviewer's label overrides the automated verdict.
// Server only.

import crypto from "node:crypto";
import * as sdb from "./db";
import { isReadOnly } from "./mode";
import { formatSv } from "./numbers";
import { sourceLinks } from "./sourceLinks";
import type { ClaimKind, Evidence, TextSource, Verdict } from "./types";
import { CLAIM_KIND_LABEL, TECHNIQUE_LABEL, TEXT_KIND_LABEL, VERDICT_LABEL } from "./types";
import { isStale, presentRows } from "./version";
import "./riksdag";

export interface RecordRow {
  evidence: Evidence;
  /** The verdict shown: a reviewer's label if there is one, else the pipeline's. */
  verdict: Verdict | null;
  labelled: boolean;
  party: string;
  speaker: string;
  date: string;
  heading: string;
  url: string;
  source?: TextSource;
  runCreatedAt: number;
}

let cache: { key: string; at: number; rows: RecordRow[] } | null = null;
const TTL_MS = 30_000;

/**
 * Every claim's newest evidence, as the public may see it (`publicOnly`), or everything (local
 * mode, for the maintainer). Cached briefly: building it reads every stored bundle.
 */
export function records(opts: { publicOnly?: boolean } = {}): RecordRow[] {
  const publicOnly = opts.publicOnly ?? isReadOnly();
  const key = publicOnly ? "public" : "all";
  if (cache && cache.key === key && Date.now() - cache.at < TTL_MS) return cache.rows;
  const hidden = publicOnly ? sdb.privateTextIds() : new Set<string>();
  const all = sdb.listAllEvidence({ limit: 100_000 }).filter((r) => !hidden.has(r.evidence.claim.speechId));
  const rows = presentRows(all, publicOnly);
  const labels = new Map(sdb.labelsFor(rows.map((r) => r.evidence.claim.claimId)).map((l) => [l.claimId, l]));
  const out: RecordRow[] = rows.map((r) => {
    const label = labels.get(r.evidence.claim.claimId);
    return { ...r, verdict: (label?.verdict as Verdict | undefined) ?? r.evidence.verdict, labelled: !!label };
  });
  cache = { key, at: Date.now(), rows: out };
  return out;
}

export const clearRecordCache = () => (cache = null);

// ---------- people ----------

/** A stable key for a speaker across texts: the name without party, lower case, ASCII. */
export function personKey(speaker: string): string {
  return speaker
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// ---------- tallies ----------

/** Verdicts that say something about truth (a check found a source); the denominator for rates. */
export const CHECKED_VERDICTS: ReadonlySet<string> = new Set(["stämmer", "stämmer_ungefär", "stämmer_inte", "vilseledande", "ifrågasatt"]);
export const ERROR_VERDICTS: ReadonlySet<string> = new Set(["stämmer_inte", "vilseledande"]);

/**
 * Least number of statements checked against a source before a party's or person's shares are
 * shown. Below it only the statements themselves are listed: a share of three is noise, and on a
 * page about named politicians noise reads as a judgement.
 */
export const MIN_CHECKED_FOR_RATES = 10;

export interface Tally {
  /** Statements found (all kinds). */
  statements: number;
  /** Statements a source settled one way or the other. */
  checked: number;
  /** stämmer + stämmer_ungefär. */
  correct: number;
  /** stämmer_inte + vilseledande, each confirmed by the second check. */
  errors: number;
  /** ifrågasatt: a trusted source disagrees, short of an error. */
  disputed: number;
  /** Rhetorical moves confirmed by the second check. */
  rhetoric: number;
  /** Texts (speeches, articles, debate turns, posts) the statements come from. */
  texts: number;
  byVerdict: Record<string, number>;
  byTechnique: Record<string, number>;
  byTextKind: Record<string, number>;
  /** Shares of the checked statements (0–1), or null below MIN_CHECKED_FOR_RATES. */
  rates: { correct: number; disputed: number; errors: number } | null;
}

const emptyTally = (): Tally => ({ statements: 0, checked: 0, correct: 0, errors: 0, disputed: 0, rhetoric: 0, texts: 0, byVerdict: {}, byTechnique: {}, byTextKind: {}, rates: null });

export function tally(rows: RecordRow[]): Tally {
  const t = emptyTally();
  const texts = new Set<string>();
  for (const r of rows) {
    if (r.evidence.stage !== "done" && r.evidence.stage !== "error") continue;
    const v = r.verdict ?? "ingen";
    t.statements++;
    texts.add(r.evidence.claim.speechId);
    t.byVerdict[v] = (t.byVerdict[v] ?? 0) + 1;
    const kind = r.source?.kind ?? "riksdag";
    t.byTextKind[kind] = (t.byTextKind[kind] ?? 0) + 1;
    if (CHECKED_VERDICTS.has(v)) t.checked++;
    if (v === "stämmer" || v === "stämmer_ungefär") t.correct++;
    if (ERROR_VERDICTS.has(v)) t.errors++;
    if (v === "ifrågasatt") t.disputed++;
    if (v === "retorik") {
      t.rhetoric++;
      const tech = r.evidence.claim.rhetoric?.technique;
      if (tech) t.byTechnique[tech] = (t.byTechnique[tech] ?? 0) + 1;
    }
  }
  t.texts = texts.size;
  t.rates = t.checked >= MIN_CHECKED_FOR_RATES ? { correct: t.correct / t.checked, disputed: t.disputed / t.checked, errors: t.errors / t.checked } : null;
  return t;
}

export interface PartyTally extends Tally {
  party: string;
  people: number;
}

export interface PersonTally extends Tally {
  key: string;
  speaker: string;
  /** The party most of their statements were made for. */
  party: string;
}

function group<K>(rows: RecordRow[], keyOf: (r: RecordRow) => K | null): Map<K, RecordRow[]> {
  const out = new Map<K, RecordRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    if (k === null) continue;
    (out.get(k) ?? out.set(k, []).get(k)!).push(r);
  }
  return out;
}

const PARTY_CODES = ["S", "M", "SD", "V", "C", "KD", "MP", "L"];

export function partyTallies(rows = records()): PartyTally[] {
  const byParty = group(rows, (r) => (PARTY_CODES.includes(r.party) ? r.party : null));
  return PARTY_CODES.map((party) => {
    const rs = byParty.get(party) ?? [];
    return { party, people: new Set(rs.map((r) => personKey(r.speaker))).size, ...tally(rs) };
  });
}

export function personTallies(rows = records(), party?: string): PersonTally[] {
  const byPerson = group(rows, (r) => (r.speaker && r.speaker !== "Okänd talare" ? personKey(r.speaker) : null));
  const out: PersonTally[] = [];
  for (const [key, rs] of byPerson) {
    const parties = new Map<string, number>();
    for (const r of rs) parties.set(r.party, (parties.get(r.party) ?? 0) + 1);
    const main = [...parties].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "-";
    if (party && main !== party) continue;
    out.push({ key, speaker: rs[0].speaker.replace(/\s*\([^)]*\)\s*$/, ""), party: main, ...tally(rs) });
  }
  return out.sort((a, b) => b.statements - a.statements || a.speaker.localeCompare(b.speaker, "sv"));
}

export const rowsForPerson = (key: string, rows = records()) => rows.filter((r) => personKey(r.speaker) === key);

// ---------- public claim records ----------

/** A claim as the open API gives it: what was said, by whom, where, the verdict and its source. */
export interface PublicClaim {
  id: string;
  kind: ClaimKind;
  kindLabel: string;
  quote: string;
  /** The figure as said, or for statements the claim as a standalone sentence. */
  claim: string;
  verdict: Verdict | null;
  verdictLabel: string;
  /** Why, in Swedish. */
  explanation: string;
  /** For rhetoric: the move, its definition and what it targets. */
  rhetoric: { technique: string; label: string; definition: string; target: string } | null;
  speaker: string;
  party: string;
  date: string;
  text: { id: string; kind: string; kindLabel: string; outlet: string; heading: string; url: string };
  evidence: { basis: Evidence["basis"]; sourceValue: string | null; sources: { title: string; url: string; quote?: string }[] };
  /** Second check outcome on an accusation, when it ran. */
  review: "bekräftad" | "underkänd" | "osäker" | null;
  /** A human reviewer set the verdict. */
  labelled: boolean;
  /** Path on this site. */
  path: string;
}

export function publicClaim(r: RecordRow): PublicClaim {
  const ev = r.evidence;
  const c = ev.claim;
  const kind = c.kind ?? "statistik";
  const sources: PublicClaim["evidence"]["sources"] = [];
  let sourceValue: string | null = null;
  if (ev.computation) {
    const links = sourceLinks(ev.computation);
    sources.push({ title: `${ev.computation.sourceShort}: ${ev.computation.tableLabel}`, url: links.data ?? links.table });
    sourceValue = formatSv(ev.computation.result, ev.computation.resultUnit, 2);
  } else if (ev.proposal?.found) {
    const f = ev.proposal.found;
    sources.push({ title: `${f.typeSv} ${f.designation}: ${f.title}`, url: f.url, quote: f.quote });
    sourceValue = formatSv(f.value, f.unit, 2);
  }
  if (ev.web && ev.basis === "webb") {
    for (const s of ev.web.sources) sources.push({ title: s.title, url: s.url, ...(s.quote && s.quoteVerified ? { quote: s.quote } : {}) });
    if (ev.web.sourceFigure) sourceValue = formatSv(ev.web.sourceFigure.value, ev.web.sourceFigure.unit, 2);
  }
  const tech = c.rhetoric ? TECHNIQUE_LABEL[c.rhetoric.technique] : null;
  return {
    id: c.claimId,
    kind,
    kindLabel: CLAIM_KIND_LABEL[kind],
    quote: c.quote,
    claim: c.stated || c.numberText ? c.numberText : c.quantitySv,
    verdict: r.verdict,
    verdictLabel: r.verdict ? VERDICT_LABEL[r.verdict] : "Ingen bedömning",
    explanation: ev.comparison?.explanationSv ?? ev.reasonSv ?? "",
    rhetoric: c.rhetoric && tech ? { technique: c.rhetoric.technique, label: tech.label, definition: tech.definition, target: c.rhetoric.targetSv } : null,
    speaker: r.speaker.replace(/\s*\([^)]*\)\s*$/, ""),
    party: r.party,
    date: r.date,
    text: {
      id: c.speechId,
      kind: r.source?.kind ?? "riksdag",
      kindLabel: r.source ? TEXT_KIND_LABEL[r.source.kind] : "Anförande i riksdagen",
      outlet: r.source?.outlet ?? "Sveriges riksdag",
      heading: r.heading,
      url: r.url,
    },
    evidence: { basis: ev.basis, sourceValue, sources },
    review: ev.review?.outcome ?? null,
    labelled: r.labelled,
    path: `/texter?id=${encodeURIComponent(c.speechId)}&claim=${c.claimId}`,
  };
}

// ---------- facts ----------

/**
 * A fact the checks established, independent of whether any speaker got it right: a figure code
 * computed from an official table, a figure copied (and verified) from a party's or the
 * government's own document, or a sentence quoted word for word from a trusted page.
 */
export interface Fact {
  id: string;
  basis: "beräknad" | "dokument" | "webb";
  /** The fact as one Swedish sentence. */
  statement: string;
  value: number | null;
  unit: string | null;
  formatted: string | null;
  /** What the figure measures, for whom, when. */
  subject: string;
  period: string;
  source: { name: string; title: string; url: string; quote?: string };
  /** When the source was read. */
  retrievedAt: string;
  /** Claims in the record that were checked against this fact. */
  claimIds: string[];
}

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

function factsOf(ev: Evidence): Fact[] {
  const c = ev.claim;
  const out: Fact[] = [];
  const comp = ev.computation;
  // A computed figure is a fact whatever the verdict; ej_kontrollerbar after a computation means the
  // cells didn't answer the claim, so the figure is still right but may describe something else.
  if (comp && ev.basis === "beräknad" && ev.query) {
    const op = ev.query.operation;
    // Each variable's labels across the cells used: a change reads "2022M10 → 2026M09".
    const byVar = new Map<string, string[]>();
    for (const cell of comp.cells) for (const [v, x] of Object.entries(cell.coords)) if (!(byVar.get(v) ?? byVar.set(v, []).get(v)!).includes(x.label)) byVar.get(v)!.push(x.label);
    // A rank fetches every value of one variable: label the fact with the ranked target's own cell.
    const target = op === "rank" ? comp.cells.find((x) => Object.values(x.coords).some((k) => k.code === ev.query!.rankTarget)) : undefined;
    const labels = target ? Object.values(target.coords).map((x) => x.label) : [...byVar.values()].map((ls) => ls.join(" → "));
    const links = sourceLinks(comp);
    const what = `${comp.tableLabel}${labels.length ? ` (${labels.join(", ")})` : ""}`;
    const opSv = op === "level" ? "" : op === "share" ? "andel: " : op === "rank" ? "plats: " : op === "ratio" ? "kvot: " : "förändring: ";
    const formatted = formatSv(comp.result, comp.resultUnit, 2);
    out.push({
      id: `f_${hash(`${comp.tableId}|${op}|${JSON.stringify(ev.query.selection)}|${JSON.stringify(ev.query.denominator ?? null)}|${!!ev.query.complement}`)}`,
      basis: "beräknad",
      statement: `${what}: ${opSv}${formatted} enligt ${comp.sourceShort}.`,
      value: comp.result,
      unit: comp.resultUnit,
      formatted,
      subject: `${c.quantitySv}, ${c.populationSv}`,
      period: c.periodSv,
      source: { name: comp.sourceShort, title: comp.tableLabel, url: links.data ?? links.table },
      retrievedAt: comp.retrievedAt,
      claimIds: [c.claimId],
    });
  }
  const f = ev.proposal?.found;
  if (f && ev.basis === "dokument") {
    const formatted = formatSv(f.value, f.unit, 2);
    out.push({
      id: `f_${hash(`${f.dokId}|${f.quote}`)}`,
      basis: "dokument",
      statement: `${f.actorSv || c.proposerSv || "Förslagsställaren"} föreslår ${c.quantitySv}: ${formatted} (${f.scopeSv}), enligt ${f.typeSv.toLowerCase()} ${f.designation}.`,
      value: f.value,
      unit: f.unit,
      formatted,
      subject: c.quantitySv,
      period: c.periodSv,
      source: { name: "Sveriges riksdag", title: `${f.typeSv} ${f.designation}: ${f.title}`, url: f.url, quote: f.quote },
      retrievedAt: f.date,
      claimIds: [c.claimId],
    });
  }
  // Web pages: only quotes found word for word on a trusted page are facts.
  if (ev.web && ev.basis === "webb") {
    for (const s of ev.web.sources) {
      if (!s.quoteVerified || !s.quote || s.stance === "context") continue;
      out.push({
        id: `f_${hash(`${s.url}|${s.quote}`)}`,
        basis: "webb",
        statement: s.quote,
        value: null,
        unit: null,
        formatted: null,
        subject: c.quantitySv,
        period: c.periodSv,
        source: { name: hostOf(s.url), title: s.title, url: s.url, quote: s.quote },
        retrievedAt: "",
        claimIds: [c.claimId],
      });
    }
  }
  return out;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Every fact in the record, merged by identity (the same table cells, the same quote). */
export function facts(rows = records()): Fact[] {
  const byId = new Map<string, Fact>();
  for (const r of rows) {
    if (isStale(r.evidence)) continue;
    for (const f of factsOf(r.evidence)) {
      const have = byId.get(f.id);
      if (have) {
        if (!have.claimIds.includes(f.claimIds[0])) have.claimIds.push(f.claimIds[0]);
        // Keep the newest reading of the source.
        if (f.retrievedAt > have.retrievedAt) Object.assign(have, { ...f, claimIds: have.claimIds });
      } else byId.set(f.id, f);
    }
  }
  return [...byId.values()];
}

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-zåäöé0-9]+/)
    .filter((w) => w.length > 1);

/**
 * Rank items by how many query words they contain (prefix match, so "arbetslös" finds
 * "arbetslösheten"), rarer words weighing more. Plain and predictable, for people and agents alike.
 */
export function searchText<T>(items: T[], q: string, textOf: (t: T) => string, limit = 20): T[] {
  const qw = [...new Set(words(q))];
  if (!qw.length) return items.slice(0, limit);
  const docs = items.map((it) => words(textOf(it)));
  const df = qw.map((w) => docs.filter((d) => d.some((x) => x.startsWith(w))).length);
  const scored = items
    .map((it, i) => {
      let score = 0;
      qw.forEach((w, j) => {
        if (docs[i].some((x) => x.startsWith(w))) score += Math.log(1 + items.length / (1 + df[j]));
      });
      return { it, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.it);
}

export const factText = (f: Fact) => `${f.statement} ${f.subject} ${f.period} ${f.source.name} ${f.source.title}`;
export const claimText = (c: PublicClaim) => `${c.quote} ${c.claim} ${c.speaker} ${c.party} ${c.text.heading} ${c.text.outlet} ${c.explanation} ${c.rhetoric?.label ?? ""}`;
