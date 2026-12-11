// Statements without a number, and rhetoric: turning the model's items into claims, the second
// check's verdicts, and the pipeline paths. Offline (the model is faked).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toClaims, type StatementItem } from "../lib/statements";
import { applyReview, NEEDS_REVIEW } from "../lib/review";
import type { Evidence, Speech } from "../lib/types";

const speech: Speech = {
  id: "txt_0123456789abcdef",
  dokId: "",
  rm: "",
  dokNummer: "",
  date: "2026-11-01",
  heading: "Debatt",
  activity: "",
  number: "",
  speaker: "A B",
  party: "S",
  text: "Moderaterna vill avskaffa hela välfärden. Regeringen har avskaffat karensavdraget. Arbetslösheten är 8,7 procent.",
  intressentId: "",
  relDokId: "",
  replik: false,
  url: "",
  source: { kind: "debattartikel", outlet: "DN" },
};

const item = (x: Partial<StatementItem>): StatementItem => ({ kind: "påstående", quote: "", claim_sv: "", period_sv: "", technique: "ingen", explanation_sv: "", target_sv: "", likely_source_sv: "", ...x });

describe("statements", () => {
  it("locates statements, keeps named rhetoric, and drops what can't be found or repeats a figure", () => {
    const claims = toClaims(
      speech,
      [
        item({ kind: "retorik", quote: "Moderaterna vill avskaffa hela välfärden.", claim_sv: "Talaren påstår att M vill avskaffa välfärden.", technique: "halmgubbe", explanation_sv: "M har inte föreslagit det.", target_sv: "M" }),
        item({ kind: "retorik", quote: "Moderaterna vill avskaffa hela välfärden.", claim_sv: "x", technique: "ingen" }),
        item({ quote: "Regeringen har avskaffat karensavdraget.", claim_sv: "Regeringen har avskaffat karensavdraget.", likely_source_sv: "Försäkringskassan" }),
        item({ quote: "Detta står inte i texten.", claim_sv: "x" }),
        item({ quote: "Arbetslösheten är 8,7 procent.", claim_sv: "Arbetslösheten är hög." }),
      ],
      { model: "m", numericSpans: [[speech.text.indexOf("Arbetslösheten"), speech.text.length]] },
    );
    assert.equal(claims.length, 2);
    const [r, f] = claims;
    assert.equal(r.kind, "retorik");
    assert.deepEqual(r.rhetoric, { technique: "halmgubbe", explanationSv: "M har inte föreslagit det.", targetSv: "M" });
    assert.equal(speech.text.slice(r.charStart, r.charEnd), r.quote);
    assert.equal(f.kind, "påstående");
    assert.equal(f.stated, null);
    assert.equal(f.numberText, "");
    assert.equal(f.notesSv, "Försäkringskassan");
  });

  it("shows rhetoric only when the second check confirms it", () => {
    assert.ok(NEEDS_REVIEW.has("retorik"));
    const ev = (): Evidence =>
      ({ claim: { kind: "retorik" }, verdict: "retorik", basis: "ingen", reasonSv: "x" }) as unknown as Evidence;
    const review = (outcome: "bekräftad" | "underkänd" | "osäker") => ({ model: "m", outcome, originalVerdict: "retorik" as const, fairReadingSv: "", objectionsSv: [], reasonSv: "skäl" });
    const kept = ev();
    applyReview(kept, review("bekräftad"));
    assert.equal(kept.verdict, "retorik");
    for (const o of ["underkänd", "osäker"] as const) {
      const e = ev();
      applyReview(e, review(o));
      assert.equal(e.verdict, "ej_kontrollerbar");
      assert.match(e.reasonSv!, /retoriskt grepp/);
    }
  });
});
