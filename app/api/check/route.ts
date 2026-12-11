import { BadRequest, jsonError, readJson } from "litmus/lib/api";
import { llmFromRequest } from "litmus/lib/llm";
import { isSpeechId, isTextId, parseModels, parseText } from "@/lib/api";
import * as sdb from "@/lib/db";
import { isReadOnly, READ_ONLY_MESSAGE } from "@/lib/mode";
import { missingKeyMessage, missingKeyProviders } from "@/lib/keys";
import { checkSpeech } from "@/lib/pipeline";
import { getSpeech } from "@/lib/riksdag";
import { debateContext } from "@/lib/transcript";
import { parseSourceSettings } from "@/lib/sources";
import type { SiffrorEvent, Speech } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/siffror/check: run the pipeline on a Riksdag speech (`{ speechId }`) or a pasted text
 * (`{ text, speaker?, party?, date?, heading? }`) or a saved text (`{ textId }`), optionally with `extractorModel` and
 * `plannerModel`. Streams NDJSON SiffrorEvents and stores the run.
 */
export async function POST(req: Request) {
  if (isReadOnly()) return jsonError(READ_ONLY_MESSAGE, 403);
  let body: Record<string, unknown>;
  let speech: Speech;
  let models: ReturnType<typeof parseModels>;
  const llm = llmFromRequest(req);
  try {
    body = await readJson(req, 1024 * 1024);
    models = parseModels(body);
    // Before anything is stored, so a request without a key leaves no orphaned text behind.
    const missing = missingKeyProviders([models.extractorModel, models.plannerModel, models.reviewerModel], llm.keys);
    if (missing.length) return jsonError(missingKeyMessage(missing), 401);
    if (isSpeechId(body.speechId)) {
      const found = getSpeech(body.speechId);
      if (!found) return jsonError("Anförandet finns inte.", 404);
      speech = found;
    } else if (isTextId(body.textId)) {
      // A saved text checked again, or a debate turn imported earlier (POST /api/debates).
      const found = sdb.getText(body.textId);
      if (!found) return jsonError("Texten finns inte.", 404);
      speech = found;
    } else {
      speech = parseText(body, sdb.newId("txt"));
      sdb.saveText(speech);
    }
  } catch (err) {
    if (err instanceof BadRequest) return jsonError(err.message, err.status);
    throw err;
  }

  const sources = parseSourceSettings(body.sources);
  const run = sdb.createRun({ speechId: speech.id, extractorModel: models.extractorModel, plannerModel: models.plannerModel });
  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: SiffrorEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          closed = true;
        }
      };
      send({ type: "run", runId: run.id });
      try {
        // A debate turn answers the turns before it ("de vill…"), as a replik answers a speech.
        const context = speech.source?.debateId ? debateContext(speech, sdb.debateTurns(speech.source.debateId)) : undefined;
        const result = await checkSpeech(speech, {
          llm,
          context,
          ...models,
          sources,
          emit: (e) => {
            if (e.type === "claim" && (e.evidence.stage === "done" || e.evidence.stage === "error")) sdb.saveEvidence(run.id, e.evidence);
            if (e.type !== "end") send(e);
          },
        });
        sdb.finishRun(run.id, result.usage, result.ms);
      } catch (err) {
        send({ type: "error", message: err instanceof Error ? err.message : String(err) });
      }
      send({ type: "end" });
      if (!closed) {
        closed = true;
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
