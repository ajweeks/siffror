import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { v1ToJsonStat } from "../lib/pxweb1";
import { parseSourceSettings, DEFAULT_SOURCE_SETTINGS } from "../lib/sources";
import { parseTableId } from "../lib/stats";

describe("table ids", () => {
  it("namespaces by source and treats bare ids as SCB", () => {
    assert.deepEqual(parseTableId("scb:TAB6387"), { source: "scb", table: "TAB6387" });
    assert.deepEqual(parseTableId("TAB6387"), { source: "scb", table: "TAB6387" });
    assert.deepEqual(parseTableId("fohm:A_Folkhalsodata/A_Mo8/x.px"), { source: "fohm", table: "A_Folkhalsodata/A_Mo8/x.px" });
  });
});

describe("PxWeb v1 metadata", () => {
  it("becomes a JSON-stat dataset with the time role", () => {
    const ds = v1ToJsonStat({
      title: "Tidig inskrivning efter ålder och år",
      variables: [
        { code: "Ålder", text: "Ålder", values: ["15-", "15-24"], valueTexts: ["Totalt 15- år", "15-24 år"], elimination: true },
        { code: "År", text: "År", values: ["2024", "2025"], valueTexts: ["2024", "2025"], time: true },
      ],
    });
    assert.deepEqual(ds.id, ["Ålder", "År"]);
    assert.deepEqual(ds.size, [2, 2]);
    assert.deepEqual(ds.role?.time, ["År"]);
    assert.equal(ds.dimension["Ålder"].category.label["15-"], "Totalt 15- år");
    assert.equal(ds.dimension["Ålder"].extension?.elimination, true);
    assert.equal(ds.dimension["År"].extension?.elimination, false);
  });
});

describe("source settings", () => {
  it("defaults and clamps to known ids", () => {
    assert.deepEqual(parseSourceSettings(undefined), DEFAULT_SOURCE_SETTINGS);
    const s = parseSourceSettings({ structured: ["scb", "nope"], webDomains: ["bra.se", "evil.example"], webFallback: false });
    assert.deepEqual(s.structured, ["scb"]);
    assert.deepEqual(s.webDomains, ["bra.se"]);
    assert.equal(s.webFallback, false);
  });
});
