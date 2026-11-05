import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cohensKappa, confusionMatrix, coverage, precisionRecall, recallByErrorType, type Pair } from "../lib/metrics";

const pairs: Pair[] = [
  { claimId: "a", predicted: "stämmer_inte", gold: "stämmer_inte", goldErrorType: "fel_period" },
  { claimId: "b", predicted: "stämmer_inte", gold: "stämmer" },
  { claimId: "c", predicted: "stämmer", gold: "stämmer_inte", goldErrorType: "fel_värde" },
  { claimId: "d", predicted: "stämmer", gold: "stämmer" },
  { claimId: "e", predicted: "ej_kontrollerbar", gold: "stämmer_inte", goldErrorType: "fel_period" },
  { claimId: "f", predicted: null, gold: "ej_kontrollerbar" },
];

describe("metrics", () => {
  it("computes precision and recall with intervals", () => {
    const pr = precisionRecall(pairs, "stämmer_inte", { samples: 200, seed: 3 });
    assert.equal(pr.tp, 1);
    assert.equal(pr.fp, 1);
    assert.equal(pr.fn, 2);
    assert.equal(pr.precision, 0.5);
    assert.ok(Math.abs(pr.recall! - 1 / 3) < 1e-9);
    assert.ok(pr.ci.precision && pr.ci.precision[0] <= 0.5 && pr.ci.precision[1] >= 0.5);
  });
  it("builds the confusion matrix and coverage", () => {
    const cm = confusionMatrix(pairs);
    assert.equal(cm.rows["stämmer_inte"]["stämmer_inte"], 1);
    assert.equal(cm.rows["stämmer_inte"]["ej_kontrollerbar"], 1);
    assert.equal(cm.rows["ej_kontrollerbar"]["ingen"], 1);
    assert.equal(coverage(pairs), 4 / 6);
  });
  it("reports recall by error type", () => {
    assert.deepEqual(recallByErrorType(pairs), { fel_period: { caught: 1, total: 2 }, fel_värde: { caught: 0, total: 1 } });
  });
  it("computes Cohen's kappa", () => {
    assert.equal(cohensKappa(["a", "b", "a", "b"], ["a", "b", "a", "b"]), 1);
    assert.ok(Math.abs(cohensKappa(["a", "a", "b", "b"], ["a", "b", "a", "b"])! - 0) < 1e-9);
    assert.equal(cohensKappa(["a"], ["a", "b"]), null);
  });
});
