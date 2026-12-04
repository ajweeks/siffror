// Riksdag speeches (anföranden): download the bulk CSV for a session, clean it into Speech
// records, and search them. Source: Sveriges riksdag, https://data.riksdagen.se/.

import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";
import { unzipSync } from "fflate";
import type { Speech } from "./types";

export const RAW_DIR = path.join(dataDir(), "raw");

/** "2025/26" → "202526", the form used in Riksdagen's file names. */
export const sessionSlug = (rm: string) => rm.replace("/", "");

/**
 * The JSON export: one file per speech with the text as HTML. (The CSV export strips every comma
 * from the text, so "8,7 procent" becomes "8 7 procent"; it also lags the JSON export.)
 */
export const bulkUrl = (rm: string) => `https://data.riksdagen.se/dataset/anforande/anforande-${sessionSlug(rm)}.json.zip`;

export const speechesFile = (rm: string) => path.join(RAW_DIR, `speeches-${sessionSlug(rm)}.jsonl`);

/** Parse RFC 4180 CSV: quoted fields, doubled quotes, embedded newlines. Returns rows of fields. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Turn the speech HTML into plain text with one blank line between paragraphs. Non-breaking
 * spaces inside numbers become ordinary spaces so "1 200 000" survives as one number.
 */
export function cleanText(raw: string): string {
  return raw
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h\d)\s*>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[   ]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "Ardalan Shekarabi (S)" → "Ardalan Shekarabi"; the party is shown separately. */
export const withoutParty = (talare: string) => talare.replace(/\s*\([^)]*\)\s*$/, "").trim();

/** "Arbetsmarknads- och integrationsminister Johan Pehrson (L)" → "Johan Pehrson". */
export function speakerName(talare: string): string {
  const noParty = talare.replace(/\s*\([^)]*\)\s*$/, "").trim();
  // Ministers and the Speaker carry a title; the name is the last two or three capitalised words.
  const words = noParty.split(" ");
  const cap = words.map((w) => /^[A-ZÅÄÖ][a-zåäöé'-]+$/.test(w) || /^(af|von|de|van|el|al)$/i.test(w));
  let start = words.length;
  while (start > 0 && cap[start - 1]) start--;
  // Titles like "Statsminister" are capitalised too; drop a leading word that ends in "minister" or "talman(nen)".
  const name = words.slice(start).filter((w) => !/minister$|talman(nen)?$|^statsrådet$/i.test(w));
  return name.join(" ") || noParty;
}

export const speechUrl = (dokId: string, number: string) => `https://data.riksdagen.se/anforande/${dokId}-${number}/html`;

/** A speech from one record of the JSON export (fields may be null there). */
export function recordToSpeech(rec: Record<string, unknown>): Speech | null {
  const get = (name: string) => {
    const v = rec[name];
    return v === null || v === undefined ? "" : String(v);
  };
  return fieldsToSpeech(get);
}

export function rowToSpeech(header: string[], row: string[]): Speech | null {
  return fieldsToSpeech((name: string) => row[header.indexOf(name)] ?? "");
}

function fieldsToSpeech(get: (name: string) => string): Speech | null {
  const dokId = get("dok_id");
  const number = get("anforande_nummer");
  if (!dokId || !number) return null;
  const text = cleanText(get("anforandetext"));
  return {
    id: `${dokId}-${number}`,
    dokId,
    rm: get("dok_rm"),
    dokNummer: get("dok_nummer"),
    date: get("dok_datum").slice(0, 10),
    heading: get("avsnittsrubrik").trim(),
    activity: get("kammaraktivitet").trim(),
    number,
    speaker: get("talare").trim(),
    party: get("parti").trim(),
    text,
    intressentId: get("intressent_id"),
    relDokId: get("rel_dok_id"),
    replik: get("replik").trim().toUpperCase() === "Y",
    url: speechUrl(dokId, number),
  };
}

/** Download the session's bulk file (unless already present) and return the records in it. */
export async function downloadBulk(rm: string, opts: { refresh?: boolean } = {}): Promise<Record<string, unknown>[]> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const zipFile = path.join(RAW_DIR, `anforande-${sessionSlug(rm)}.json.zip`);
  if (opts.refresh || !fs.existsSync(zipFile)) {
    const res = await fetch(bulkUrl(rm));
    if (!res.ok) throw new Error(`Riksdagen answered ${res.status} for ${bulkUrl(rm)}`);
    fs.writeFileSync(zipFile, Buffer.from(await res.arrayBuffer()));
  }
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipFile)));
  const decoder = new TextDecoder("utf-8");
  const out: Record<string, unknown>[] = [];
  for (const [name, bytes] of Object.entries(files)) {
    if (!name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(decoder.decode(bytes).replace(/^\ufeff/, "")) as { anforande?: Record<string, unknown> };
      if (parsed.anforande) out.push(parsed.anforande);
    } catch {
      console.error(`skipping unreadable ${name}`);
    }
  }
  if (!out.length) throw new Error("The zip file held no speeches.");
  return out;
}

/** Download and normalise one session into JSONL. Returns the speeches. */
export async function ingest(rm: string, opts: { refresh?: boolean } = {}): Promise<Speech[]> {
  const records = await downloadBulk(rm, opts);
  const speeches: Speech[] = [];
  const seen = new Set<string>();
  for (const rec of records) {
    const s = recordToSpeech(rec);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    speeches.push(s);
  }
  speeches.sort((a, b) => a.date.localeCompare(b.date) || Number(a.dokNummer) - Number(b.dokNummer) || Number(a.number) - Number(b.number));
  fs.writeFileSync(speechesFile(rm), speeches.map((s) => JSON.stringify(s)).join("\n") + "\n");
  return speeches;
}

let cache: { rm: string; speeches: Speech[] } | null = null;

/** The ingested speeches for a session, from the JSONL file (cached in memory). */
export function loadSpeeches(rm = "2025/26"): Speech[] {
  if (cache?.rm === rm) return cache.speeches;
  const file = speechesFile(rm);
  if (!fs.existsSync(file)) return [];
  const speeches = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Speech);
  cache = { rm, speeches };
  return speeches;
}

export function getSpeech(id: string, rm = "2025/26"): Speech | null {
  return loadSpeeches(rm).find((s) => s.id === id) ?? null;
}

/**
 * The speech a replik answers: the one just before it in the same debate (repliker alternate
 * between two speakers). Null for anything that isn't a replik in the Riksdag data.
 */
export function answeredSpeech(speech: Speech): Speech | null {
  if (!speech.replik || !speech.dokId || !/^\d+$/.test(speech.number)) return null;
  const n = Number(speech.number) - 1;
  if (n < 1) return null;
  return getSpeech(`${speech.dokId}-${n}`, speech.rm || undefined);
}

/** The answered speech as context for the extractor, or undefined. */
export function replyContext(speech: Speech, chars = 2500): string | undefined {
  const prev = answeredSpeech(speech);
  if (!prev) return undefined;
  const text = prev.text.length > chars ? `${prev.text.slice(0, chars)}…` : prev.text;
  return `${prev.speaker} (${prev.party}):\n${text}`;
}

// Let the database module resolve speech metadata without importing this file.
import { setSpeechLookup } from "./db";
setSpeechLookup((id) => getSpeech(id));

/** The parties with seats; chairs and "-" are left out of samples. */
export const PARTIES = ["S", "M", "SD", "V", "C", "KD", "MP", "L"];

/** Speeches by members (not the Speaker or deputy speakers) with enough text to hold a claim. */
export const isMemberSpeech = (s: Speech) => PARTIES.includes(s.party) && s.text.length >= 300 && !/talman/i.test(s.speaker.split(" ")[0]);

export interface SpeechFilter {
  q?: string;
  /** One party, kept for the CLI; `parties` takes several. */
  party?: string;
  parties?: string[];
  /** Date prefix ("2026-03" matches all of March). */
  date?: string;
  /** Inclusive ISO date range. */
  from?: string;
  to?: string;
  /** Extra test applied before the limit, e.g. "has been checked". */
  where?: (s: Speech) => boolean;
  limit?: number;
}

/** Simple search over speaker, heading and date, newest first; every word must match somewhere. */
export function searchSpeeches(f: SpeechFilter, rm = "2025/26"): Speech[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const parties = f.parties?.length ? new Set(f.parties) : f.party ? new Set([f.party]) : null;
  const out: Speech[] = [];
  const all = loadSpeeches(rm);
  for (let i = all.length - 1; i >= 0; i--) {
    const s = all[i];
    if (parties && !parties.has(s.party)) continue;
    if (f.date && !s.date.startsWith(f.date)) continue;
    if (f.from && s.date < f.from) continue;
    if (f.to && s.date > f.to) continue;
    if (words.length) {
      const hay = `${s.speaker} ${s.heading} ${s.date} ${s.party} ${s.id}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
    }
    if (f.where && !f.where(s)) continue;
    out.push(s);
    if (out.length >= (f.limit ?? 50)) break;
  }
  return out;
}

/** A seeded shuffle (mulberry32), so samples can be reproduced from the seed. */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draw `n` member speeches with equal numbers per party where possible. */
export function sampleSpeeches(n: number, seed: number, rm = "2025/26"): Speech[] {
  const rnd = seededRandom(seed);
  const byParty = new Map<string, Speech[]>();
  for (const s of loadSpeeches(rm).filter(isMemberSpeech)) byParty.set(s.party, [...(byParty.get(s.party) ?? []), s]);
  for (const list of byParty.values()) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  const out: Speech[] = [];
  const parties = PARTIES.filter((p) => byParty.has(p));
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const p of parties) {
      const s = byParty.get(p)![round];
      if (s && out.length < n) {
        out.push(s);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}
