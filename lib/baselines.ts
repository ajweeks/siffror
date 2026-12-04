// Baseline checkers for the comparison in the brief: a closed-book model that judges from memory,
// and a model with web search. Both answer with the same Swedish verdict set as the pipeline, so
// their output drops into the same metrics. They are deliberately simple: the question is how
// much the structured pipeline adds over "ask the model".

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { estimateCost, inputTokens, webSearchTool } from "litmus/lib/anthropic";
import type { Llm } from "litmus/lib/llm";
import { research } from "litmus/lib/llm";
import { providerOf } from "litmus/lib/models";
import { formatSv } from "./numbers";
import { addLlmUsage, NO_LLM_USAGE, structured, type LlmUsage } from "./llm";
import type { Claim, Evidence, Speech, Verdict } from "./types";
import { VERDICTS } from "./types";

export type Condition = "closed_book" | "web_search";

const VerdictSchema = z.object({
  // The baselines answer with the verdicts in VERDICT_RULES; "ifrågasatt" is the pipeline's own.
  verdict: z.enum(VERDICTS.filter((v) => v !== "ifrågasatt") as [Verdict, ...Verdict[]]),
  /** The figure the model believes is right, in Swedish, or empty. */
  correct_value_sv: z.string(),
  source_sv: z.string(),
  reasoning_sv: z.string(),
  confidence: z.number(),
});

const VERDICT_RULES = `Bedömningar:
- "stämmer": talarens siffra stämmer med den officiella statistiken vid den precision talaren använde.
- "stämmer_ungefär": nära, men utanför vad avrundningen tillåter.
- "stämmer_inte": siffran motsäger statistiken under den rimligaste tolkningen av påståendet.
- "vilseledande": siffran stämmer men ramen eller jämförelsen ger en felaktig bild.
- "ej_kontrollerbar": för vagt, eller storhet/period/population saknas.
- "annan_källa": bygger troligen på en annan källa än SCB (Brå, Arbetsförmedlingen, Migrationsverket, statsbudgeten m.fl.).
Svara med verdict, correct_value_sv (den siffra du anser vara rätt, med period och källa, eller tom sträng), source_sv (tabell/sida du stöder dig på, eller tom), reasoning_sv (2–4 meningar) och confidence (0–1).`;

const CLOSED_SYSTEM = `Du är en faktagranskare som bedömer sifferpåståenden i svenska riksdagsanföranden mot officiell statistik, framför allt SCB. Du har inga verktyg: svara utifrån vad du vet. Var ärlig om osäkerhet: om du inte minns siffran, välj "ej_kontrollerbar" och låg confidence hellre än att gissa.

${VERDICT_RULES}`;

const SEARCH_SYSTEM = `Du är en faktagranskare som bedömer sifferpåståenden i svenska riksdagsanföranden mot officiell statistik, framför allt SCB:s statistikdatabas (statistikdatabasen.scb.se) och scb.se. Använd webbsökning för att hitta den officiella siffran för rätt period och population. Föredra SCB framför sekundära källor. Högst fem sökningar. Dagens datum anges i frågan; talaren kan bara ha känt till uppgifter publicerade före anförandet.

${VERDICT_RULES}

Skriv först kort vad du hittade, med källor, och avsluta med bedömningen med fälten på egna rader.`;

export function baselineUser(claim: Claim, speech: Speech): string {
  const stated = claim.stated ? formatSv(claim.stated.value, claim.stated.unit, 2) : claim.numberText;
  return `<pastaende>
Citat: "${claim.quote}"
Tal: ${claim.numberText} (${stated})
Storhet: ${claim.quantitySv}; population: ${claim.populationSv}; period: ${claim.periodSv}${claim.comparisonPeriodSv ? `; jämförelseperiod: ${claim.comparisonPeriodSv}` : ""}
Typ: ${claim.claimType}
Anförande: ${speech.speaker} (${speech.party}), ${speech.date}, "${speech.heading}"
</pastaende>

Bedöm påståendet.`;
}

const RECORD_SYSTEM = `Du omvandlar en faktagranskares anteckningar till ett strukturerat svar. Kopiera bedömningen, siffran, källan, resonemanget och confidence från anteckningarna utan att ändra dem. Saknas ett fält: "ej_kontrollerbar", tom sträng respektive 0.5.`;

function toEvidence(claim: Claim, condition: Condition, model: string, v: z.infer<typeof VerdictSchema> | null, usage: LlmUsage, ms: number, searches = 0): Evidence {
  return {
    claim,
    stage: v ? "done" : "error",
    candidates: [],
    query: null,
    computation: null,
    comparison: null,
    verdict: v?.verdict ?? null,
    basis: "ingen",
    web: null,
    reasonSv: v ? `[${condition}, ${model}${searches ? `, ${searches} sökningar` : ""}] ${v.reasoning_sv}${v.correct_value_sv ? ` Rätt värde enligt modellen: ${v.correct_value_sv}.` : ""}${v.source_sv ? ` Källa: ${v.source_sv}.` : ""} (confidence ${v.confidence})` : null,
    error: v ? null : "Modellen avböjde.",
    cost: usage,
    ms,
  };
}

/** Condition 1: no tools. */
export async function closedBook(llm: Llm, model: string, claim: Claim, speech: Speech): Promise<Evidence> {
  const started = Date.now();
  const res = await structured(llm, { model, system: CLOSED_SYSTEM, user: baselineUser(claim, speech), schema: VerdictSchema, name: "verdict", effort: "medium", maxTokens: 3000 });
  return toEvidence(claim, "closed_book", model, res.data, res.usage, Date.now() - started);
}

/** Condition 2: the model may search the web, then a structured call records its verdict. */
export async function webSearch(llm: Llm, model: string, claim: Claim, speech: Speech): Promise<Evidence> {
  const started = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const system = `${SEARCH_SYSTEM}\n\nDagens datum: ${today}.`;
  let notes = "";
  let usage = NO_LLM_USAGE;
  let searches = 0;
  if (providerOf(model) === "anthropic") {
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: baselineUser(claim, speech) }];
    for (let turn = 0; turn < 5; turn++) {
      const res = await llm.anthropic().messages.create({
        model,
        max_tokens: 8000,
        output_config: { effort: "medium" },
        system,
        tools: [webSearchTool(model, 5)],
        messages,
      });
      usage = addLlmUsage(usage, { inputTokens: inputTokens(res.usage), outputTokens: res.usage.output_tokens, costUsd: estimateCost(model, res.usage) });
      searches += res.usage.server_tool_use?.web_search_requests ?? 0;
      notes += res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
      if (res.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: res.content });
    }
  } else {
    const found = await research(llm, { model, system, user: baselineUser(claim, speech), maxSearches: 5 });
    notes = found.text;
    usage = addLlmUsage(usage, { inputTokens: found.usage.inputTokens, outputTokens: found.usage.outputTokens, costUsd: found.usage.costUsd });
    searches = found.usage.searches;
  }
  const rec = await structured(llm, { model, system: RECORD_SYSTEM, user: `<anteckningar>\n${notes}\n</anteckningar>`, schema: VerdictSchema, name: "verdict", effort: "low", maxTokens: 2000 });
  usage = addLlmUsage(usage, rec.usage);
  return toEvidence(claim, "web_search", model, rec.data, usage, Date.now() - started, searches);
}

export const CONDITIONS: Record<Condition, (llm: Llm, model: string, claim: Claim, speech: Speech) => Promise<Evidence>> = {
  closed_book: closedBook,
  web_search: webSearch,
};
