// Structured LLM calls for the pipeline, on top of litmus's provider layer. Claude goes through the
// SDK's zod output format; other providers get the JSON schema and their reply is validated here.

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { estimateCost, inputTokens } from "litmus/lib/anthropic";
import { complete, Llm } from "litmus/lib/llm";
import { providerOf } from "litmus/lib/models";
import type { ApiKeys } from "litmus/lib/providers";

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export const NO_LLM_USAGE: LlmUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
export const addLlmUsage = (a: LlmUsage, b: LlmUsage): LlmUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  costUsd: a.costUsd + b.costUsd,
});

export type Effort = "low" | "medium" | "high";

export interface StructuredArgs<T extends z.ZodType> {
  model: string;
  system: string;
  user: string;
  schema: T;
  /** Schema name for providers that want one. */
  name: string;
  maxTokens?: number;
  effort?: Effort;
}

const stripFence = (text: string) => text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");

/** One structured call. `data` is null when the model refused. Throws on malformed output. */
export async function structured<T extends z.ZodType>(llm: Llm, a: StructuredArgs<T>): Promise<{ data: z.infer<T> | null; usage: LlmUsage }> {
  const maxTokens = a.maxTokens ?? 8000;
  if (providerOf(a.model) === "anthropic") {
    const res = await llm.anthropic().messages.parse({
      model: a.model,
      max_tokens: maxTokens,
      output_config: { effort: a.effort ?? "medium", format: zodOutputFormat(a.schema) },
      system: a.system,
      messages: [{ role: "user", content: a.user }],
    });
    const usage = { inputTokens: inputTokens(res.usage), outputTokens: res.usage.output_tokens, costUsd: estimateCost(a.model, res.usage) };
    if (res.stop_reason === "refusal") return { data: null, usage };
    if (!res.parsed_output) throw new Error(`${a.model} returned no structured output (stop reason ${res.stop_reason}).`);
    return { data: res.parsed_output as z.infer<T>, usage };
  }
  const res = await complete(llm, {
    model: a.model,
    system: a.system,
    user: a.user,
    schema: { name: a.name, schema: z.toJSONSchema(a.schema) as Record<string, unknown> },
    maxTokens,
  });
  const usage = { inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens, costUsd: res.usage.costUsd };
  if (res.refused) return { data: null, usage };
  return { data: a.schema.parse(JSON.parse(stripFence(res.text))) as z.infer<T>, usage };
}

/**
 * Keys from the environment, for the CLI and evals. (The web server never does this: its keys
 * come from the browser, per request.)
 */
export function llmFromEnv(): Llm {
  const env = process.env;
  const keys: ApiKeys = {};
  const set = (k: keyof ApiKeys, v: string | undefined) => {
    if (v?.trim()) keys[k] = v.trim();
  };
  set("anthropic", env.ANTHROPIC_API_KEY);
  set("openai", env.OPENAI_API_KEY);
  set("google", env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY);
  set("xai", env.XAI_API_KEY);
  set("mistral", env.MISTRAL_API_KEY);
  set("deepseek", env.DEEPSEEK_API_KEY);
  set("alibaba", env.DASHSCOPE_API_KEY ?? env.ALIBABA_API_KEY);
  set("zai", env.ZAI_API_KEY);
  set("nvidia", env.NVIDIA_API_KEY);
  set("openrouter", env.OPENROUTER_API_KEY);
  return new Llm(keys);
}
