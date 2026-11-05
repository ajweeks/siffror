// Which API keys a check needs, and how to say one is missing. Shared by the browser (to gate the
// run buttons) and the check route (to answer a request sent without one), so both say the same.

import { providerOf } from "litmus/lib/models";
import type { ApiKeys, Provider } from "litmus/lib/providers";
import { PROVIDERS } from "litmus/lib/providers";

/** The providers serving these models that have no key in `keys`, in first-use order. */
export function missingKeyProviders(models: string[], keys: ApiKeys): Provider[] {
  const need = [...new Set(models.map(providerOf))];
  return need.filter((p) => !keys[p]?.trim());
}

/**
 * The Swedish sentence for a missing key. siffror runs on its own origin, so a key saved in litmus
 * isn't visible here; the sentence says so, since that is the usual cause.
 */
export function missingKeyMessage(providers: Provider[]): string {
  const names = providers.map((p) => PROVIDERS[p].label).join(" och ");
  return `Ingen API-nyckel för ${names} i den här webbläsaren. Klistra in en i rutan till vänster eller under Om › API-nycklar. Nycklar som sparats i litmus syns inte här, eftersom siffror körs på en egen adress.`;
}

/** Placeholder for a key field. */
export const keyPlaceholder = (p: Provider) => (p === "anthropic" ? "sk-ant-…" : p === "openrouter" ? "sk-or-…" : p === "openai" ? "sk-proj-…" : "API-nyckel");

/** Why a pasted string can't be a key for `provider`, in Swedish, or null if it could be. */
export function keyProblemSv(raw: string, provider: Provider): string | null {
  const key = raw.trim();
  if (!key) return "Klistra in en nyckel.";
  if (/\s/.test(key)) return "En API-nyckel innehåller inga mellanslag eller radbrytningar.";
  if (/[^\x21-\x7e]/.test(key)) return "Nyckeln innehåller tecken som API-nycklar inte har.";
  if (key.length < 20) return "För kort för att vara en API-nyckel.";
  if (provider === "anthropic" && !key.startsWith("sk-ant-")) return "En Anthropic-nyckel börjar med sk-ant-.";
  if (provider === "openrouter" && !key.startsWith("sk-or-")) return "En OpenRouter-nyckel börjar med sk-or-.";
  if (provider === "openai" && (!key.startsWith("sk-") || key.startsWith("sk-ant-") || key.startsWith("sk-or-"))) return "En OpenAI-nyckel börjar med sk- (men inte sk-ant- eller sk-or-).";
  return null;
}
