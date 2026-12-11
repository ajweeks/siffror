// Statements that contradict each other in a debate, checked together. Offline.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { Llm } from "litmus/lib/llm";
import { candidates, contradictionsUser, counterpartOf, findContradictions, validPairs } from "../lib/contradictions";
import { reviewUser } from "../lib/review";
import type { Claim, Evidence, Speech } from "../lib/types";
import { webPrompts } from "../lib/webcheck";

const turn = (id: string, speaker: string, party: string): Speech => ({
  id, dokId: "", rm: "", dokNummer: "", date: "2026-06-10", heading: "Partiledardebatt", activity: "", number: "",
  speaker, party, text: "…", intressentId: "", relDokId: "", replik: false, url: "",
});

const ev = (speech: Speech, quote: string, kind: Claim["kind"], verdict: Evidence["verdict"] = "stämmer"): Evidence => ({
  claim: {
    claimId: `c_${speech.id}_${quote.length}`, speechId: speech.id, quote, charStart: 0, charEnd: quote.length, numberText: "", stated: null,
    quantitySv: quote, populationSv: "", periodSv: "okänd", comparisonPeriodSv: "", claimType: "level", topic: "annat", eligible: true,
    notesSv: "", searchTermsSv: [], kind, extractorModel: "m",
  },
  stage: "done", candidates: [], query: null, computation: null, comparison: null, verdict, basis: "webb", web: null, reasonSv: null, error: null,
  cost: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, ms: 0,
});

const m = turn("txt_1", "Ulf Kristersson", "M");
const v = turn("txt_2", "Nooshi Dadgostar", "V");
const m2 = turn("txt_3", "Ulf Kristersson", "M");
const turns = [
  { speech: m, evidence: [ev(m, "Det finns inga förslag om att införa marknadshyror.", "påstående"), ev(m, "Inflationen var 10 procent.", "statistik")] },
  { speech: v, evidence: [ev(v, "Nu går ni till val på att införa marknadshyror i hela beståndet.", "påstående", "ifrågasatt"), ev(v, "Ni vill driva människor ur deras hem.", "retorik")] },
  { speech: m2, evidence: [ev(m2, "Ni vill återinföra fastighetsskatten.", "påstående")] },
];

const fakeLlm = (reply: unknown) =>
  Llm.fromClient({
    apiKey: "test",
    messages: { parse: async () => ({ parsed_output: reply, stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } }) },
  } as unknown as Anthropic);

describe("contradictions", () => {
  it("offers only statements read on the web, keyed in order", () => {
    const c = candidates(turns);
    assert.deepEqual(c.map((x) => x.key), ["p1", "p2", "p3"]);
    assert.deepEqual(c.map((x) => x.ev.claim.kind), ["påstående", "påstående", "påstående"]);
    assert.match(contradictionsUser(c), /p2 \| Nooshi Dadgostar \(V\) \| "Nu går ni till val/);
  });

  it("keeps pairs of two speakers with known keys, each statement once", () => {
    const c = candidates(turns);
    const pairs = validPairs(
      [
        { a: "p1", b: "p2", point_sv: "Om M vill införa marknadshyror." },
        { a: "p2", b: "p3", point_sv: "Används redan." },
        { a: "p1", b: "p3", point_sv: "Samma talare." },
        { a: "p9", b: "p1", point_sv: "Okänd nyckel." },
        { a: "p3", b: "p2", point_sv: "" },
      ],
      c,
    );
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].a.speech.speaker, "Ulf Kristersson");
    assert.equal(pairs[0].b.speech.speaker, "Nooshi Dadgostar");
  });

  it("asks the model only when there are two statements to compare", async () => {
    const none = await findContradictions(fakeLlm({ pairs: [] }), "claude-sonnet-5-5", candidates(turns).slice(0, 1));
    assert.equal(none.pairs.length, 0);
    assert.equal(none.usage.costUsd, 0);
    const found = await findContradictions(fakeLlm({ pairs: [{ a: "p1", b: "p2", point_sv: "Om M vill införa marknadshyror." }] }), "claude-sonnet-5-5", candidates(turns));
    assert.equal(found.pairs.length, 1);
  });

  it("puts the other side in the web check and the second check", () => {
    const c = candidates(turns);
    const other = counterpartOf(c[1], "Om M vill införa marknadshyror.");
    const user = webPrompts(["riksdagen.se"], "påstående", other).verifierUser!("Det finns inga förslag om marknadshyror.", "…", "…");
    assert.match(user, /<motpart>\nNooshi Dadgostar \(V\) säger i samma debatt/);
    assert.match(user, /båda sidor/);
    assert.doesNotMatch(webPrompts(["riksdagen.se"], "påstående").verifierUser!("x", "y", "z"), /motpart/);
    const e = { ...c[0].ev, verdict: "stämmer_inte" as const, counterpart: other };
    assert.match(reviewUser(e, m), /<motpart>[\s\S]*inget bevis i sig/);
  });

  it("asks a web check of a statement for every part", () => {
    const system = webPrompts(["riksdagen.se"], "påstående").verifierSystem!("facts" as never, "2026-12-11", "tool");
    assert.match(system, /stöder varje led/);
  });
});
