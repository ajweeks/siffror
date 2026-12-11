// Client-safe helpers shared by the pages: labels, colours, local settings and small formatters.
// Nothing here touches Node APIs.

"use client";

import { authHeaders } from "litmus/lib/client";
import type { ApiKeys, Provider } from "litmus/lib/providers";
import { missingKeyProviders } from "./keys";
import { DEFAULT_SOURCE_SETTINGS, type SourceSettings } from "./sources";
import type { Evidence, Verdict } from "./types";
import { VERDICT_LABEL } from "./types";

export const PARTIES = ["S", "M", "SD", "V", "C", "KD", "MP", "L"];

/** "Ardalan Shekarabi (S)" → "Ardalan Shekarabi". */
export const withoutParty = (talare: string) => talare.replace(/\s*\([^)]*\)\s*$/, "").trim();

/** The CSS class that carries a verdict's colour (see siffror.css). */
/** A stale verdict (older rules, see lib/version.ts) is shown grey: it is not a current finding. */
export const verdictClass = (ev: Pick<Evidence, "stage" | "verdict" | "stale">) => `v-${ev.stale ? "pending" : ev.stage === "error" ? "error" : (ev.verdict ?? "pending")}`;

export const verdictLabel = (v: string | null | undefined, stage?: Evidence["stage"]) =>
  v && v in VERDICT_LABEL ? VERDICT_LABEL[v as Verdict] : stage === "error" ? "Fel" : stage && stage !== "done" ? STAGE_LABEL[stage] : "Ingen bedömning";

export const STAGE_LABEL: Record<Evidence["stage"], string> = {
  extracted: "Hittat",
  retrieving: "Söker tabell",
  planning: "Väljer tabell",
  fetching: "Hämtar data",
  reviewing: "Granskas",
  done: "Klar",
  error: "Fel",
};

export const BASIS_LABEL: Record<Evidence["basis"], string> = { beräknad: "Beräknad ur tabell", dokument: "Läst i riksdagsdokument", webb: "Läst på webben", ingen: "Ej kontrollerad" };

export const TOPIC_LABEL: Record<string, string> = { befolkning: "Befolkning", arbetsmarknad: "Arbetsmarknad", priser: "Priser", annat: "Annat" };

export const TYPE_LABEL: Record<string, string> = {
  level: "nivå",
  absolute_change: "förändring",
  percent_change: "förändring i %",
  percentage_point_change: "förändring i p.e.",
  ratio: "kvot",
  share: "andel",
  rank: "rangordning",
};

/** Order for summaries: problems first. */
export const VERDICT_ORDER: Verdict[] = ["stämmer_inte", "vilseledande", "ifrågasatt", "retorik", "stämmer_ungefär", "stämmer", "ej_kontrollerbar", "annan_källa"];

const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? "";
  } catch {
    return "";
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // Storage blocked; settings just won't persist.
  }
};

const SOURCES_KEY = "siffror.sources";
const MODELS_KEY = "siffror.models";

export function loadSourceSettings(): SourceSettings {
  try {
    const v = JSON.parse(read(SOURCES_KEY) || "null");
    return v && typeof v === "object" ? { ...DEFAULT_SOURCE_SETTINGS, ...v } : DEFAULT_SOURCE_SETTINGS;
  } catch {
    return DEFAULT_SOURCE_SETTINGS;
  }
}
export const saveSourceSettings = (s: SourceSettings) => write(SOURCES_KEY, JSON.stringify(s));

export interface ModelSettings {
  extractorModel: string;
  plannerModel: string;
  /** The second check on claims judged wrong. */
  reviewerModel: string;
}
export const DEFAULT_MODELS: ModelSettings = { extractorModel: "claude-sonnet-5-5", plannerModel: "claude-opus-5-5", reviewerModel: "claude-opus-5-5" };

/** Models offered per role. The planner also runs the web check, so it needs web search. */
export const MODEL_CHOICES: Record<keyof ModelSettings, string[]> = {
  extractorModel: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna"],
  plannerModel: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "gpt-6.1-sol", "gpt-6-luna"],
  reviewerModel: ["claude-opus-5-5", "claude-sonnet-5-5", "gpt-6-astra", "gpt-6.1-sol"],
};
export function loadModelSettings(): ModelSettings {
  try {
    const v = JSON.parse(read(MODELS_KEY) || "null");
    if (!v || typeof v !== "object") return DEFAULT_MODELS;
    // A stored id that is no longer offered falls back to the default rather than failing the check.
    const pick = (k: keyof ModelSettings) => (MODEL_CHOICES[k].includes(v[k]) ? (v[k] as string) : DEFAULT_MODELS[k]);
    return { extractorModel: pick("extractorModel"), plannerModel: pick("plannerModel"), reviewerModel: pick("reviewerModel") };
  } catch {
    return DEFAULT_MODELS;
  }
}
export const saveModelSettings = (m: ModelSettings) => write(MODELS_KEY, JSON.stringify(m));

/** Read an NDJSON stream line by line. */
export async function readNdjson<T>(res: Response, onEvent: (e: T) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line) as T);
      } catch {
        // skip a damaged line
      }
    }
  }
}

export const dateSv = (ms: number) => new Date(ms).toLocaleDateString("sv-SE");

/** Split `text` around case-insensitive matches of every word in `q`, for highlighting. */
export function highlightParts(text: string, q: string): { text: string; hit: boolean }[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [{ text, hit: false }];
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text
    .split(re)
    .filter((part) => part !== "")
    .map((part) => ({ text: part, hit: re.test(part) && (re.lastIndex = 0) === 0 }));
}

/** The keys the next request will actually carry (stored and not switched off in litmus settings). */
export function sentKeys(): ApiKeys {
  return Object.fromEntries(Object.entries(authHeaders()).map(([h, k]) => [h.replace(/^x-key-/, ""), k]));
}

/** Providers the selected models need a key for that this browser won't send. */
export function missingKeys(): Provider[] {
  const m = loadModelSettings();
  return missingKeyProviders([m.extractorModel, m.plannerModel, m.reviewerModel], sentKeys());
}

/** Verdicts that count as an error in the speech: what the default view highlights. */
export const PROBLEM_VERDICTS: ReadonlySet<string> = new Set<Verdict>(["stämmer_inte", "vilseledande", "ifrågasatt", "retorik"]);

/** A reviewer's label overrides the automated verdict, in both directions. */
export const isProblem = (ev: Pick<Evidence, "stage" | "verdict" | "stale">, labelVerdict?: string | null) =>
  PROBLEM_VERDICTS.has(labelVerdict ?? (ev.stage === "done" && !ev.stale ? (ev.verdict ?? "") : ""));

export type ClaimView = "fel" | "alla";
const VIEW_KEY = "siffror.view";
export const loadView = (): ClaimView => (read(VIEW_KEY) === "alla" ? "alla" : "fel");
export const saveView = (v: ClaimView) => write(VIEW_KEY, v);

/**
 * Check a saved text (a debate turn, a text checked before) with this browser's keys and settings,
 * calling `onEvent` for each streamed event. Resolves when the run ends; throws on a refused request.
 */
export async function checkSavedText(textId: string, onEvent: (e: import("./types").SiffrorEvent) => void) {
  const res = await fetch("/api/check", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ textId, ...loadModelSettings(), sources: loadSourceSettings() }),
  });
  if (!res.ok || !res.body) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? res.statusText);
  }
  await readNdjson(res, onEvent);
}
