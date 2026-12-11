// Debates we transcribe ourselves (party-leader debates on TV, radio interviews): a transcript in
// one of a few plain forms becomes one text per speaker turn, so each turn is checked like any other
// text with one speaker and party, and the turns share a debate id. No model, no I/O.
//
// Accepted forms, one turn per speaker label:
//   Magdalena Andersson (S): Vi har sett…
//   [00:12:34] Ulf Kristersson (M): Det stämmer inte…
//   00:12:34 Programledare: Nästa fråga…
// and WebVTT with voice tags (`<v Ulf Kristersson (M)>…`), where cues of one speaker in a row merge.
// A line without a label continues the turn before it.

import crypto from "node:crypto";
import type { Speech } from "./types";

export interface Turn {
  speaker: string;
  /** Party code, or "-" for moderators, journalists and anyone without one. */
  party: string;
  text: string;
  startSec?: number;
}

const PARTY_CODES = ["S", "M", "SD", "V", "C", "KD", "L", "MP"];

/** "01:02:03", "02:03", "01:02:03.500" → seconds. */
export function parseTimestamp(t: string): number | undefined {
  const m = t.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?$/);
  if (!m) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** "Ulf Kristersson (M)" → { speaker, party }; an unknown or missing party is "-". */
export function parseSpeakerLabel(label: string, parties: Record<string, string> = {}): { speaker: string; party: string } {
  const m = label.trim().match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const speaker = (m ? m[1] : label).trim().replace(/\s+/g, " ");
  const raw = (m?.[2] ?? parties[speaker] ?? "").trim().toUpperCase();
  return { speaker, party: PARTY_CODES.includes(raw) ? raw : "-" };
}

// A label is a name of one to five words (letters, hyphens, dots) with an optional "(PARTI)".
const LABEL = /^(?:\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d+)?)\]?\s+)?([\p{Lu}][\p{L}.'’-]*(?:\s+[\p{L}.'’-]+){0,4}(?:\s*\([^)]{1,20}\))?)\s*:\s+(.*)$/u;

function parsePlain(text: string, parties: Record<string, string>): Turn[] {
  const turns: Turn[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // "Dessutom: vi har…" looks like a label. A bare name (no party, no timestamp, not in `parties`)
  // counts as a speaker only if it labels at least two lines.
  const bare = new Map<string, number>();
  for (const line of lines) {
    const m = line.match(LABEL);
    if (m && !m[1] && !/\(/.test(m[2])) bare.set(m[2], (bare.get(m[2]) ?? 0) + 1);
  }
  const isLabel = (m: RegExpMatchArray) => !!m[1] || /\(/.test(m[2]) || m[2] in parties || (bare.get(m[2]) ?? 0) >= 2;
  for (const line of lines) {
    const found = line.match(LABEL);
    const m = found && isLabel(found) ? found : null;
    if (m) {
      const who = parseSpeakerLabel(m[2], parties);
      const startSec = m[1] ? parseTimestamp(m[1]) : undefined;
      const last = turns[turns.length - 1];
      if (last && last.speaker === who.speaker) last.text += `\n\n${m[3].trim()}`;
      else turns.push({ ...who, text: m[3].trim(), ...(startSec !== undefined ? { startSec } : {}) });
    } else if (turns.length) {
      turns[turns.length - 1].text += `\n\n${line}`;
    }
  }
  return turns;
}

function parseVtt(text: string, parties: Record<string, string>): Turn[] {
  const turns: Turn[] = [];
  let start: number | undefined;
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const timing = lines.findIndex((l) => l.includes("-->"));
    if (timing < 0) continue;
    start = parseTimestamp(lines[timing].split("-->")[0]);
    for (const line of lines.slice(timing + 1)) {
      const v = line.match(/^<v(?:\.[^ >]*)?\s+([^>]+)>(.*?)(?:<\/v>)?$/);
      const body = (v ? v[2] : line).replace(/<[^>]+>/g, "").trim();
      if (!body) continue;
      const last = turns[turns.length - 1];
      const who = v ? parseSpeakerLabel(v[1], parties) : last ? { speaker: last.speaker, party: last.party } : { speaker: "Okänd talare", party: "-" };
      if (last && last.speaker === who.speaker) last.text += ` ${body}`;
      else turns.push({ ...who, text: body, ...(start !== undefined ? { startSec: start } : {}) });
    }
  }
  return turns;
}

/**
 * The speaker turns of a transcript. `parties` maps names to party codes for transcripts that
 * label speakers by name only ("Ulf Kristersson: …").
 */
export function parseTranscript(text: string, parties: Record<string, string> = {}): Turn[] {
  const t = text.replace(/^﻿/, "");
  const turns = /^WEBVTT/.test(t.trimStart()) ? parseVtt(t, parties) : parsePlain(t, parties);
  return turns.map((x) => ({ ...x, text: x.text.trim() })).filter((x) => x.text);
}

export const newDebateId = () => `deb_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
export const isDebateId = (v: unknown): v is string => typeof v === "string" && /^deb_[a-f0-9]{16}$/.test(v);

export interface DebateMeta {
  title: string;
  /** The programme or broadcaster ("SVT Partiledardebatt", "Ekots lördagsintervju"). */
  outlet: string;
  date: string;
  /** Where the recording can be seen or heard. */
  url: string;
}

/** One text per turn, sharing a debate id. Ids come from `newId` so the caller decides the store. */
export function debateTexts(turns: Turn[], meta: DebateMeta, debateId: string, newId: () => string): Speech[] {
  return turns.map((t, i) => ({
    id: newId(),
    dokId: "",
    rm: "",
    dokNummer: "",
    date: meta.date,
    heading: meta.title,
    activity: "",
    number: String(i + 1),
    speaker: t.speaker,
    party: t.party,
    text: t.text,
    intressentId: "",
    relDokId: "",
    // Every turn after the first answers what came before it.
    replik: i > 0,
    url: meta.url,
    source: { kind: "debatt", outlet: meta.outlet, debateId, turn: i + 1, ...(t.startSec !== undefined ? { startSec: t.startSec } : {}) },
  }));
}

/** Turns worth checking: a party's representatives, not moderators or journalists. */
export const isPoliticianTurn = (s: Pick<Speech, "party" | "text">) => PARTY_CODES.includes(s.party) && s.text.length >= 80;

/** The turns just before this one, as context for the extractor ("de" and "ni" need resolving). */
export function debateContext(turn: Speech, all: Speech[], chars = 2500): string | undefined {
  const n = turn.source?.turn;
  if (!turn.source?.debateId || !n || n < 2) return undefined;
  const before = all
    .filter((s) => s.source?.debateId === turn.source!.debateId && (s.source?.turn ?? 0) < n)
    .sort((a, b) => (b.source!.turn ?? 0) - (a.source!.turn ?? 0));
  const parts: string[] = [];
  let used = 0;
  for (const s of before) {
    if (used >= chars) break;
    const text = s.text.length > chars - used ? `${s.text.slice(0, chars - used)}…` : s.text;
    parts.unshift(`${s.speaker} (${s.party}):\n${text}`);
    used += text.length;
  }
  return parts.join("\n\n") || undefined;
}

// ---------- machine transcripts with numbered voices ----------
// scripts/transcribe-debate.sh labels voices "Speaker 1", "Speaker 2"…; a person names them before
// import, because a turn must never be pinned on a politician by guesswork.

const VOICE = /^(\[[\d:.,]+\]\s+)?(Speaker \d+):\s*/;

/** The numbered voices in a transcript, with how much each says and its first words, to name them by. */
export function voices(text: string): { label: string; turns: number; chars: number; sample: string }[] {
  const by = new Map<string, { label: string; turns: number; chars: number; sample: string }>();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(VOICE);
    if (!m) continue;
    const said = line.slice(m[0].length).trim();
    const v = by.get(m[2]) ?? { label: m[2], turns: 0, chars: 0, sample: "" };
    v.turns++;
    v.chars += said.length;
    if (v.sample.length < 160) v.sample = `${v.sample} ${said}`.trim().slice(0, 160);
    by.set(m[2], v);
  }
  return [...by.values()].sort((a, b) => Number(a.label.split(" ")[1]) - Number(b.label.split(" ")[1]));
}

/**
 * Put names on numbered voices: `names` maps "Speaker 3" to "Ulf Kristersson (M)" or to a non-politician
 * ("Programledare"). Every voice must be named; the unnamed ones are returned so nothing is guessed.
 */
export function nameVoices(text: string, names: Record<string, string>): { text: string; unnamed: string[] } {
  const unnamed = new Set<string>();
  const out = text
    .split(/\r?\n/)
    .map((line) =>
      line.replace(VOICE, (all, ts: string | undefined, label: string) => {
        const name = names[label]?.trim();
        if (!name) {
          unnamed.add(label);
          return all;
        }
        return `${ts ?? ""}${name}: `;
      }),
    )
    .join("\n");
  return { text: out, unnamed: [...unnamed] };
}
