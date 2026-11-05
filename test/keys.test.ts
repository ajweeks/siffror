import assert from "node:assert/strict";
import { test } from "node:test";
import { keyProblemSv, missingKeyMessage, missingKeyProviders } from "../lib/keys";

test("missingKeyProviders: reports each needed provider once, ignoring blank keys", () => {
  assert.deepEqual(missingKeyProviders(["claude-sonnet-5-5", "claude-opus-5-5"], {}), ["anthropic"]);
  assert.deepEqual(missingKeyProviders(["claude-sonnet-5-5"], { anthropic: "   " }), ["anthropic"]);
  assert.deepEqual(missingKeyProviders(["claude-sonnet-5-5"], { anthropic: "sk-ant-xxxxxxxxxxxxxxxxxxxx" }), []);
  assert.deepEqual(missingKeyProviders(["claude-sonnet-5-5", "openrouter:openai/gpt-6"], { anthropic: "sk-ant-xxxxxxxxxxxxxxxxxxxx" }), ["openrouter"]);
  // An OpenRouter key doesn't stand in for an Anthropic one.
  assert.deepEqual(missingKeyProviders(["claude-sonnet-5-5"], { openrouter: "sk-or-xxxxxxxxxxxxxxxxxxxx" }), ["anthropic"]);
});

test("missingKeyMessage: Swedish, names the providers and the litmus pitfall, no 'Settings'", () => {
  const msg = missingKeyMessage(["anthropic", "openrouter"]);
  assert.match(msg, /Anthropic och OpenRouter/);
  assert.match(msg, /litmus/);
  assert.doesNotMatch(msg, /Settings/);
});

test("keyProblemSv: catches paste slips and the wrong provider's key", () => {
  assert.equal(keyProblemSv("  sk-ant-api03-abcdefghijklmnopqrstuvwxyz \n", "anthropic"), null);
  assert.ok(keyProblemSv("", "anthropic"));
  assert.ok(keyProblemSv("sk-ant-abc def ghijklmnopqrstuvwxyz", "anthropic"));
  assert.ok(keyProblemSv("sk-ant-short", "anthropic"));
  assert.ok(keyProblemSv("sk-or-v1-abcdefghijklmnopqrstuvwxyz", "anthropic"));
  assert.ok(keyProblemSv("sk-ant-api03-abcdefghijklmnopqrstuvwxyz", "openrouter"));
  assert.ok(keyProblemSv("sk-ant-api03-abcdefghijklmnopqrstuvwxyzå", "anthropic"));
  assert.equal(keyProblemSv("sk-proj-abcdefghijklmnopqrstuvwxyz", "openai"), null);
  assert.ok(keyProblemSv("sk-ant-api03-abcdefghijklmnopqrstuvwxyz", "openai"));
});
