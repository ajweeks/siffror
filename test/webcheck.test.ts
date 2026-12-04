import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSwedishNumber } from "../lib/numbers";
import type { Claim, Speech } from "../lib/types";
import { isTextItself, settleWebVerdict, sourceFigureVerdict } from "../lib/webcheck";

const pasted: Speech = {
  id: "file-kompetens_txt", dokId: "", rm: "", dokNummer: "", date: "2026-01-22", heading: "Vi ger vården en kompetensmiljard (Aftonbladet)", activity: "", number: "",
  speaker: "Elisabet Lann m.fl.", party: "KD", text: "", intressentId: "", relDokId: "", replik: false, url: "",
};

describe("the checked text as its own source", () => {
  it("recognises a pasted article republished under its headline", () => {
    assert.equal(isTextItself({ url: "https://www.regeringen.se/debattartiklar/2026/01/beslutet-vi-ger-varden-en-kompetensmiljard/", title: "x" }, pasted), true);
    assert.equal(isTextItself({ url: "https://www.socialstyrelsen.se/statistik/vard/", title: "Vården i siffror" }, pasted), false);
  });
  it("recognises the protocol of the speech's own debate", () => {
    const speech = { ...pasted, id: "HD09121-48", dokId: "HD09121", heading: "Arbetsmarknad" };
    assert.equal(isTextItself({ url: "https://www.riksdagen.se/sv/dokument-och-lagar/dokument/protokoll/protokoll-2025-26-121_hd09121/", title: "Protokoll" }, speech), true);
    assert.equal(isTextItself({ url: "https://www.riksdagen.se/sv/dokument-och-lagar/dokument/motion/x_hd091210/", title: "Motion" }, speech), false);
  });
});

describe("the web source's figure, judged by code", () => {
  it("gives a bare number the source's magnitude and applies the usual margins", () => {
    const out = sourceFigureVerdict(parseSwedishNumber("250", { defaultUnit: "kronor" }), "Budgeten bygger på utlåning om **220 miljarder kronor** över tolv år.");
    assert.equal(out?.value, 220e9);
    assert.equal(out?.codeVerdict, "stämmer_inte");
  });
  it("agrees when the figures agree", () => {
    assert.equal(sourceFigureVerdict(parseSwedishNumber("8,7 procent"), "Arbetslösheten var **8,7 procent** i oktober (SCB).")?.codeVerdict, "stämmer");
  });
  it("does nothing without a marked figure", () => {
    assert.equal(sourceFigureVerdict(parseSwedishNumber("8,7 procent"), "SCB anger 8,7 procent."), null);
  });
});

describe("settling a web verdict", () => {
  const speech = { ...pasted, id: "HD0953-41", dokId: "HD0953", heading: "Kommunikationer" };
  const claim = { stated: parseSwedishNumber("1 700"), kind: "statistik" } as Claim;
  const page = (stance: "supports" | "contradicts" | "context", quoteVerified = false) => ({ url: "https://bransch.trafikverket.se/aktuellt/vaxlar", title: "Växlar", quote: quoteVerified ? "106 växlar byttes ut 2025." : "", stance, retrieved: true, quoteVerified });
  const settle = (verdict: string, confidence: number, sources: ReturnType<typeof page>[], summary = "Trafikverket: **106 växlar** byttes ut 2025.") =>
    settleWebVerdict({ verdict, summary, confidence }, sources, claim, speech, ["trafikverket.se"]).verdict;

  it("calls a claim disputed when a trusted source disagrees but the quote isn't verified", () => {
    assert.equal(settle("refuted", 0.6, [page("contradicts")]), "ifrågasatt");
  });
  it("keeps an error that meets the bar", () => {
    assert.equal(settle("refuted", 0.9, [page("contradicts", true)]), "stämmer_inte");
  });
  it("says nothing when the reader is unsure", () => {
    assert.equal(settle("refuted", 0.4, [page("contradicts")]), "ej_kontrollerbar");
  });
  it("disputes a lenient reading when code finds the figures far apart", () => {
    assert.equal(settle("partially_supported", 0.6, [page("supports")]), "ifrågasatt");
  });
  it("never disputes on the checked text itself", () => {
    const own = { ...page("contradicts"), url: "https://www.riksdagen.se/sv/dokument-och-lagar/dokument/protokoll/x_hd0953/" };
    assert.equal(settleWebVerdict({ verdict: "refuted", summary: "**106 växlar**", confidence: 0.6 }, [own], claim, speech, ["riksdagen.se"]).verdict, "ej_kontrollerbar");
  });
});
