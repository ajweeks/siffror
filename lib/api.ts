// Request parsing for the /api/siffror routes.

import { BadRequest } from "litmus/lib/api";
import { getModel, isCheckerModel, isOpenRouterModel, providerOf } from "litmus/lib/models";
import { DEFAULT_REVIEWER } from "./review";
import type { Speech, TextKind } from "./types";
import { ERROR_LABEL, TEXT_KINDS, VERDICT_LABEL } from "./types";

export const DEFAULT_MODELS = { extractorModel: "claude-sonnet-5-5", plannerModel: "claude-opus-5-5", reviewerModel: DEFAULT_REVIEWER };

/** A model id this app knows (extraction and review need structured output, not web search). */
export const isPipelineModel = (id: unknown): id is string => typeof id === "string" && (!!getModel(id) || isOpenRouterModel(id));

/** The planner also runs the web fallback, so it needs web search (every Claude model has it). */
export const isPlannerModel = (id: unknown): id is string => isPipelineModel(id) && (providerOf(id) === "anthropic" || isCheckerModel(id));

export function parseModels(body: Record<string, unknown>): { extractorModel: string; plannerModel: string; reviewerModel: string } {
  const extractorModel = body.extractorModel ?? DEFAULT_MODELS.extractorModel;
  const plannerModel = body.plannerModel ?? DEFAULT_MODELS.plannerModel;
  const reviewerModel = body.reviewerModel ?? DEFAULT_MODELS.reviewerModel;
  if (!isPipelineModel(extractorModel) || !isPlannerModel(plannerModel) || !isPipelineModel(reviewerModel)) throw new BadRequest("Okänd modell.");
  return { extractorModel, plannerModel, reviewerModel };
}

const SPEECH_ID = /^[A-Z0-9]{3,12}-\d{1,4}$/;
export const isSpeechId = (v: unknown): v is string => typeof v === "string" && SPEECH_ID.test(v);
export const isTextId = (v: unknown): v is string => typeof v === "string" && /^txt_[a-f0-9]{16}$/.test(v);

export const MAX_TEXT_CHARS = 60_000;

/** A pasted text as a Speech record, with the fields a request may set. */
export function parseText(body: Record<string, unknown>, id: string): Speech {
  const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
  const text = str(body.text, MAX_TEXT_CHARS + 1);
  if (!text) throw new BadRequest("Ingen text.");
  if (text.length > MAX_TEXT_CHARS) throw new BadRequest(`Texten får vara högst ${MAX_TEXT_CHARS.toLocaleString("sv-SE")} tecken.`);
  const date = str(body.date, 10);
  // What the text is decides whether the public site shows it, so it must be chosen.
  const kind = str(body.kind, 20) as TextKind;
  if (!TEXT_KINDS.includes(kind)) throw new BadRequest("Ange vad det är för text.");
  const url = str(body.url, 1000);
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new BadRequest("Länken måste börja med http:// eller https://.");
  return {
    id,
    dokId: "",
    rm: "",
    dokNummer: "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
    heading: str(body.heading, 200, "Inklistrad text"),
    activity: "",
    number: "",
    speaker: str(body.speaker, 120, "Okänd talare"),
    party: str(body.party, 10, "-"),
    text,
    intressentId: "",
    relDokId: "",
    replik: false,
    url,
    source: { kind, outlet: str(body.outlet, 120) },
  };
}

export function parseLabel(body: Record<string, unknown>) {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const claimId = str(body.claimId, 40);
  const labeller = str(body.labeller, 80) || "granskare";
  const verdict = str(body.verdict, 40);
  const errorType = str(body.errorType, 40) || null;
  if (!/^c_[a-f0-9]{16}$/.test(claimId)) throw new BadRequest("Ogiltigt claimId.");
  if (!(verdict in VERDICT_LABEL)) throw new BadRequest("Ogiltig bedömning.");
  if (errorType && !(errorType in ERROR_LABEL)) throw new BadRequest("Ogiltig feltyp.");
  return { claimId, labeller, verdict, errorType, rationale: str(body.rationale, 4000), evidenceUrl: str(body.evidenceUrl, 1000) };
}
