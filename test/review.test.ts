import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { Llm } from "litmus/lib/llm";
import { applyReview, reviewEvidence, reviewUser } from "../lib/review";
import type { Evidence, Speech } from "../lib/types";
import { onDomains } from "../lib/webcheck";

const speech: Speech = {
  id: "HD0000-1", dokId: "", rm: "", dokNummer: "", date: "2026-03-01", heading: "Arbetsmarknad", activity: "", number: "",
  speaker: "Anna Andersson (S)", party: "S", text: "Inledning. Arbetslösheten är 9,5 procent i dag. Avslutning.", intressentId: "", relDokId: "", replik: false, url: "",
};

const wrong = (): Evidence => ({
  claim: {
    claimId: "c_0123456789abcdef", speechId: speech.id, quote: "Arbetslösheten är 9,5 procent i dag.", charStart: 11, charEnd: 47, numberText: "9,5 procent",
    stated: { value: 9.5, unit: "procent", modifier: "exakt", decimals: 1 } as never, quantitySv: "arbetslöshet", populationSv: "15–74 år", periodSv: "senaste",
    comparisonPeriodSv: "", claimType: "level", topic: "arbetsmarknad", eligible: true, notesSv: "", searchTermsSv: [], extractorModel: "m",
  },
  stage: "done", candidates: [], query: null, computation: null,
  comparison: null, verdict: "stämmer_inte", basis: "beräknad", web: null, reasonSv: null, error: null,
  cost: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, ms: 0,
});

/** An Llm whose Claude client answers `parse` with `reply`, or throws it if it's an Error. */
const fakeLlm = (reply: unknown) =>
  Llm.fromClient({
    apiKey: "test",
    messages: {
      parse: async () => {
        if (reply instanceof Error) throw reply;
        return { parsed_output: reply, stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } };
      },
    },
  } as unknown as Anthropic);

describe("second check", () => {
  it("keeps a confirmed error", async () => {
    const ev = wrong();
    const { review } = await reviewEvidence(fakeLlm({ outcome: "bekräftad", fair_reading_sv: "AKU 15–74", objections_sv: [], reason_sv: "Samma mått." }), "claude-opus-5-5", ev, speech);
    applyReview(ev, review);
    assert.equal(ev.verdict, "stämmer_inte");
    assert.equal(ev.review?.outcome, "bekräftad");
  });

  it("withdraws an error the reviewer rejects or doubts, keeping the original verdict", async () => {
    for (const outcome of ["underkänd", "osäker"] as const) {
      const ev = wrong();
      const { review } = await reviewEvidence(fakeLlm({ outcome, fair_reading_sv: "", objections_sv: ["Annan definition"], reason_sv: "Talaren kan mena registrerad arbetslöshet." }), "claude-opus-5-5", ev, speech);
      applyReview(ev, review);
      assert.equal(ev.verdict, "ej_kontrollerbar");
      assert.equal(ev.review?.originalVerdict, "stämmer_inte");
      assert.match(ev.reasonSv!, /registrerad arbetslöshet/);
    }
  });

  it("never publishes an error when the review call fails", async () => {
    const ev = wrong();
    const { review, usage } = await reviewEvidence(fakeLlm(new Error("overloaded")), "claude-opus-5-5", ev, speech);
    applyReview(ev, review);
    assert.equal(ev.verdict, "ej_kontrollerbar");
    assert.equal(review.outcome, "osäker");
    assert.match(review.error!, /overloaded/);
    assert.equal(usage, null);
  });

  it("shows the reviewer the claim in its context", () => {
    const text = reviewUser(wrong(), speech);
    assert.match(text, /Inledning\. Arbetslösheten är 9,5 procent/);
    assert.match(text, /<claim>[\s\S]*9,5 procent[\s\S]*<\/claim>/);
  });
});

describe("web sources", () => {
  it("accepts only the trusted domains and their subdomains", () => {
    const domains = ["scb.se", "bra.se"];
    assert.ok(onDomains("https://www.scb.se/hitta-statistik/", domains));
    assert.ok(onDomains("https://statistikdatabasen.scb.se/x", domains));
    assert.ok(!onDomains("https://notscb.se/", domains));
    assert.ok(!onDomains("https://scb.se.evil.example/", domains));
    assert.ok(!onDomains("not a url", domains));
  });
});

describe("second check of a disputed claim", () => {
  const disputed = (): Evidence => ({ ...wrong(), verdict: "ifrågasatt", basis: "webb" });
  it("keeps it when the reviewer is unsure, withdraws it on a fair reading", async () => {
    const ev = disputed();
    applyReview(ev, (await reviewEvidence(fakeLlm({ outcome: "osäker", fair_reading_sv: "", objections_sv: [], reason_sv: "Oklart." }), "m", ev, speech)).review);
    assert.equal(ev.verdict, "ifrågasatt");
    const ev2 = disputed();
    applyReview(ev2, (await reviewEvidence(fakeLlm({ outcome: "underkänd", fair_reading_sv: "", objections_sv: [], reason_sv: "Annan storhet." }), "m", ev2, speech)).review);
    assert.equal(ev2.verdict, "ej_kontrollerbar");
  });
  it("downgrades an unconfirmed web error to disputed, never below", async () => {
    const ev: Evidence = { ...wrong(), basis: "webb" };
    applyReview(ev, (await reviewEvidence(fakeLlm({ outcome: "osäker", fair_reading_sv: "", objections_sv: [], reason_sv: "Bara ett år." }), "m", ev, speech)).review);
    assert.equal(ev.verdict, "ifrågasatt");
    assert.equal(ev.review?.originalVerdict, "stämmer_inte");
  });
  it("withdraws it when the review call fails", async () => {
    const ev = disputed();
    applyReview(ev, (await reviewEvidence(fakeLlm(new Error("overloaded")), "m", ev, speech)).review);
    assert.equal(ev.verdict, "ej_kontrollerbar");
  });
});
