import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { latestPeriodBefore, periodEnd, periodLabelSv } from "../lib/periods";

describe("periods", () => {
  it("ends periods on their last day", () => {
    assert.equal(periodEnd("2025"), "2025-12-31");
    assert.equal(periodEnd("2026M02"), "2026-02-28");
    assert.equal(periodEnd("2024M02"), "2024-02-29");
    assert.equal(periodEnd("2025K4"), "2025-12-31");
    assert.equal(periodEnd("2025K1"), "2025-03-31");
    assert.equal(periodEnd("2024H1"), "2024-06-30");
    assert.equal(periodEnd("2024/25"), "2025-12-31");
    assert.equal(periodEnd("totalt"), null);
  });
  it("finds the latest period a speaker could have known", () => {
    assert.equal(latestPeriodBefore(["2025M11", "2025M12", "2026M01", "2026M02", "2026M03"], "2026-02-25"), "2026M01");
    assert.equal(latestPeriodBefore(["2023", "2024", "2025"], "2026-02-25"), "2025");
    assert.equal(latestPeriodBefore(["2023K4", "2024K1"], "2023-01-01"), null);
  });
  it("labels periods in Swedish", () => {
    assert.equal(periodLabelSv("2026M02"), "februari 2026");
    assert.equal(periodLabelSv("2025K4"), "fjärde kvartalet 2025");
    assert.equal(periodLabelSv("2025"), "2025");
  });
});
