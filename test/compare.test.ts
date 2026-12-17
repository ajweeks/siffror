import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compare, compareDirection, findAlternatives, fractionBand, judge, oppositeStarts, sensitivity, toComputedUnit, tolerances } from "../lib/compare";
import { parseSwedishNumber } from "../lib/numbers";
import type { Probes } from "../lib/compute";
import { cellsOf } from "../lib/jsonstat";
import { inferUnit } from "../lib/compute";
import { validatePlan, type Plan } from "../lib/plan";
import type { JsonStat } from "../lib/stats";
import type { Computation, StatedValue, StatQuery } from "../lib/types";

const stated = (value: number, over: Partial<StatedValue> = {}): StatedValue => ({ value, unit: "procent", precisionExp: -1, modifier: "exakt", text: String(value), ...over });

describe("tolerances and judge", () => {
  it("accepts rounding, flags near misses, rejects the rest", () => {
    // Within 5 % (0,435 points of 8,7) is "stämmer"; within 10 % is "ungefär".
    assert.equal(judge(stated(8.7), 8.74).verdict, "stämmer");
    assert.equal(judge(stated(8.7), 9.1).verdict, "stämmer");
    assert.equal(judge(stated(8.7), 9.2).verdict, "stämmer_ungefär");
    assert.equal(judge(stated(8.7), 10).verdict, "stämmer_inte");
    const t = tolerances(stated(8.7));
    assert.ok(Math.abs(t.strict - 0.435) < 1e-9);
    assert.ok(Math.abs(t.loose - 0.87) < 1e-9);
  });
  it("lets 5 % pass, but at most one percentage point", () => {
    const n = stated(100_000, { unit: "antal", precisionExp: 4 });
    assert.equal(judge(n, 95_500).verdict, "stämmer");
    assert.equal(judge(n, 94_000).verdict, "stämmer_ungefär");
    assert.equal(tolerances(stated(84, { precisionExp: 0 })).strict, 1);
    assert.equal(judge(stated(84, { precisionExp: 0 }), 85.5).verdict, "stämmer_ungefär");
  });
  it("caps the loose tolerance for percentages at two points", () => {
    assert.equal(tolerances(stated(50, { precisionExp: 0 })).loose, 2);
    assert.equal(tolerances(stated(8, { precisionExp: 0 })).loose, 1);
    assert.equal(judge(stated(60, { precisionExp: 0 }), 61.8).verdict, "stämmer_ungefär");
    assert.equal(tolerances(stated(0.5)).loose, 0.1); // 2 × strict
  });
  it("uses relative tolerance for counts", () => {
    const s = stated(100_000, { unit: "antal", precisionExp: 4 });
    assert.equal(tolerances(s).strict, 5000);
    assert.equal(tolerances(s).loose, 10_000);
    assert.equal(judge(s, 90_600).verdict, "stämmer_ungefär");
    assert.equal(judge(s, 67_300).verdict, "stämmer_inte");
  });
  it("honours qualifiers", () => {
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "drygt" }), 8.9).verdict, "stämmer");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "drygt" }), 7.2).verdict, "stämmer_ungefär");
    assert.equal(judge(stated(1, { precisionExp: 0, modifier: "drygt" }), 0.6).verdict, "stämmer_ungefär");
    assert.equal(judge(stated(1, { precisionExp: 0, modifier: "drygt" }), 1.3).verdict, "stämmer");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "knappt" }), 7.6).verdict, "stämmer");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "över" }), 12).verdict, "stämmer");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "över" }), 7).verdict, "stämmer_ungefär");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "över" }), 6.5).verdict, "stämmer_inte");
    assert.equal(judge(stated(8, { precisionExp: 0, modifier: "under" }), 7).verdict, "stämmer");
    assert.equal(judge(stated(8.5, { precisionExp: 0, range: [8, 9] }), 8.9).verdict, "stämmer");
    assert.equal(judge(stated(8.5, { precisionExp: 0, range: [8, 9] }), 9.9).verdict, "stämmer_ungefär");
  });
  it("doubles the rounding tolerance for 'cirka'", () => {
    assert.equal(judge(stated(8.7, { modifier: "cirka" }), 8.79).verdict, "stämmer");
  });
});

describe("toComputedUnit", () => {
  it("turns 'fördubblats' into a percent change", () => {
    const v = toComputedUnit(stated(2, { unit: "gånger", precisionExp: 0 }), "procent")!;
    assert.equal(v.value, 100);
    assert.equal(v.unit, "procent");
  });
  it("refuses incompatible units", () => {
    assert.equal(toComputedUnit(stated(5, { unit: "kronor" }), "procent"), null);
    assert.equal(toComputedUnit(stated(5, { unit: "antal" }), "kronor"), null);
  });
  it("adopts the computed unit for an unknown one", () => {
    assert.equal(toComputedUnit(stated(5, { unit: "annan" }), "antal")!.unit, "annan");
  });
});

/** A small AKU-like table: unemployment rate by age over four years. */
const META: JsonStat = {
  version: "2.0",
  class: "dataset",
  label: "Arbetslöshet efter ålder. År 2022-2025",
  source: "SCB",
  updated: "2026-01-23T07:00:00Z",
  role: { time: ["Tid"], metric: ["ContentsCode"] },
  id: ["Alder", "ContentsCode", "Tid"],
  size: [2, 1, 4],
  dimension: {
    Alder: { label: "ålder", category: { index: { "15-24": 0, "tot15-74": 1 }, label: { "15-24": "15–24 år", "tot15-74": "totalt 15–74 år" } }, extension: { elimination: true } },
    ContentsCode: {
      label: "tabellinnehåll",
      category: { index: { X: 0 }, label: { X: "Arbetslöshetstal, procent" }, unit: { X: { base: "procent", decimals: 1 } } },
      extension: { elimination: false },
    },
    Tid: { label: "år", category: { index: { "2022": 0, "2023": 1, "2024": 2, "2025": 3 }, label: { "2022": "2022", "2023": "2023", "2024": "2024", "2025": "2025" } }, extension: { elimination: false } },
  },
};
const DATA: JsonStat = { ...META, value: [21.0, 22.5, 24.0, 23.1, 7.5, 7.7, 8.4, 8.7] };

describe("validatePlan", () => {
  const base: Plan = {
    decision: "query",
    table_id: "TAB1",
    operation: "level",
    complement: false,
    selection: [
      { variableCode: "Alder", valueCodes: ["tot15-74"] },
      { variableCode: "ContentsCode", valueCodes: ["X"] },
      { variableCode: "Tid", valueCodes: ["2025"] },
    ],
    denominator: [],
    rank_over: "",
    rank_target: "",
    expected_unit: "procent",
    metadata_notes_sv: [],
    reasoning_sv: "",
    retry_search_terms_sv: [],
  };
  it("accepts a valid level query", () => {
    assert.deepEqual(validatePlan(base, META, "2026-02-25"), []);
  });
  it("rejects unknown variables and values", () => {
    const bad = { ...base, selection: [...base.selection.slice(0, 2), { variableCode: "Tid", valueCodes: ["2030"] }, { variableCode: "Kon", valueCodes: ["1"] }] };
    const errors = validatePlan(bad, META, "2026-02-25");
    assert.ok(errors.some((e) => e.includes('"2030"')));
    assert.ok(errors.some((e) => e.includes('"Kon"')));
  });
  it("rejects periods after the speech", () => {
    const errors = validatePlan(base, META, "2025-06-01");
    assert.ok(errors.some((e) => e.includes("efter anförandet")));
  });
  it("requires two periods for a change and one otherwise", () => {
    const change = { ...base, operation: "percent_change" as const };
    assert.ok(validatePlan(change, META, "2026-02-25").some((e) => e.includes("två värden")));
    const ok = { ...change, selection: [...base.selection.slice(0, 2), { variableCode: "Tid", valueCodes: ["2024", "2025"] }] };
    assert.deepEqual(validatePlan(ok, META, "2026-02-25"), []);
  });
  it("lets eliminable variables be left out but not others", () => {
    const noAge = { ...base, selection: base.selection.slice(1) };
    assert.deepEqual(validatePlan(noAge, META, "2026-02-25"), []);
    const noContents = { ...base, selection: [base.selection[0], base.selection[2]] };
    assert.ok(validatePlan(noContents, META, "2026-02-25").some((e) => e.includes("måste anges")));
  });
});

describe("cellsOf", () => {
  it("walks values in row-major dimension order", () => {
    const cells = cellsOf(DATA);
    assert.equal(cells.length, 8);
    assert.equal(cells[0].coords.Alder.code, "15-24");
    assert.equal(cells[0].coords.Tid.code, "2022");
    assert.equal(cells[0].value, 21.0);
    assert.equal(cells[7].coords.Alder.label, "totalt 15–74 år");
    assert.equal(cells[7].value, 8.7);
  });
});

describe("alternatives and sensitivity", () => {
  const q: StatQuery = {
    tableId: "TAB1",
    operation: "level",
    selection: [
      { variableCode: "Alder", valueCodes: ["tot15-74"] },
      { variableCode: "ContentsCode", valueCodes: ["X"] },
      { variableCode: "Tid", valueCodes: ["2025"] },
    ],
    metadataNotesSv: [],
    reasoningSv: "",
    plannerModel: "test",
  };
  const comp: Computation = {
    tableId: "scb:TAB1",
    sourceId: "scb",
    sourceShort: "SCB",
    tableLabel: META.label,
    tableUrl: "",
    scbUnit: "procent",
    scale: 1,
    cells: [],
    result: 8.7,
    resultUnit: "procent",
    traceSv: [],
    tableUpdated: META.updated,
    retrievedAt: "",
    cacheKeys: [],
  };
  const series = cellsOf(DATA).filter((c) => c.coords.Alder.code === "tot15-74");
  const probes: Probes = {
    series: { cells: series, unit: { unit: "procent", scale: 1, scbUnit: "procent" } },
    byDim: [{ dim: "Alder", labelSv: "ålder", cells: cellsOf(DATA).filter((c) => c.coords.Tid.code === "2025") }],
    cacheKeys: [],
  };
  it("finds the period and the group a wrong figure belongs to", () => {
    const alts = findAlternatives(stated(8.4), q, META, probes, comp);
    assert.equal(alts[0].dimensionSv, "period");
    assert.equal(alts[0].label, "2024");
    const alts2 = findAlternatives(stated(23.1), q, META, probes, comp);
    assert.equal(alts2[0].dimensionSv, "ålder");
    assert.equal(alts2[0].label, "15–24 år");
  });
  it("never calls an inverted share wrong (16 % stated, 84,3 % with the property)", () => {
    const share: StatQuery = { ...q, operation: "share" };
    const c = compare({ stated: stated(16, { precisionExp: 0, text: "16 procent" }) } as never, share, META, { ...comp, result: 84.3 }, { series: null, byDim: [], cacheKeys: [] }, "2026-03-01");
    assert.equal(c.verdict, "ej_kontrollerbar");
    assert.match(c.explanationSv, /motsatta andelen/);
    // A real error on a share is still reported.
    const wrong = compare({ stated: stated(60, { precisionExp: 0, text: "60 procent" }) } as never, share, META, { ...comp, result: 84.3 }, { series: null, byDim: [], cacheKeys: [] }, "2026-03-01");
    assert.equal(wrong.verdict, "stämmer_inte");
  });
  it("computes the change from other start periods", () => {
    const change: StatQuery = { ...q, operation: "percentage_point_change", selection: [q.selection[0], q.selection[1], { variableCode: "Tid", valueCodes: ["2024", "2025"] }] };
    const s = sensitivity(change, META, probes)!;
    assert.deepEqual(
      s.map((x) => [x.fromLabel, x.result]),
      [
        ["2023", 1],
        ["2024", 0.3],
      ],
    );
  });
});

describe("inferUnit", () => {
  const ds: JsonStat = {
    ...META,
    id: ["Arbetskraftstillh", "ContentsCode", "Tid"],
    size: [2, 1, 1],
    dimension: {
      Arbetskraftstillh: { label: "arbetskraftstillhörighet", category: { index: { ALÖS: 0, ALÖSP: 1 }, label: { ALÖS: "arbetslösa, 1 000-tal", ALÖSP: "arbetslöshetstal, procent" } } },
      ContentsCode: { label: "tabellinnehåll", category: { index: { X: 0 }, label: { X: "Befolkningen 15-74 år" }, unit: { X: { base: "tusental/procent", decimals: 1 } } } },
      Tid: { label: "månad", category: { index: { "2026M01": 0 }, label: { "2026M01": "2026M01" } } },
    },
    value: [489.7, 8.9],
  };
  it("resolves a mixed content unit from the coordinate labels", () => {
    const [count, rate] = cellsOf(ds);
    assert.deepEqual(inferUnit(ds, count), { unit: "antal", scale: 1000, scbUnit: "tusental/procent" });
    assert.equal(inferUnit(ds, rate).unit, "procent");
  });
  it("trusts a clear content unit over a dimension label that only names the index", () => {
    const kpi: JsonStat = {
      ...META,
      id: ["Index", "ContentsCode", "Tid"],
      size: [1, 1, 1],
      dimension: {
        Index: { label: "index", category: { index: { KPI: 0 }, label: { KPI: "Konsumentprisindex (KPI)" } } },
        ContentsCode: { label: "tabellinnehåll", category: { index: { X: 0 }, label: { X: "Årsförändring" }, unit: { X: { base: "procent", decimals: 1 } } } },
        Tid: { label: "månad", category: { index: { "2025M09": 0 }, label: { "2025M09": "2025M09" } } },
      },
      value: [0.9],
    };
    assert.equal(inferUnit(kpi, cellsOf(kpi)[0]).unit, "procent");
  });
  it("reads plain 'antal' and 'procent' bases", () => {
    const [cell] = cellsOf(DATA);
    assert.equal(inferUnit(META, cell).unit, "procent");
  });
  it("reads Eurostat's English unit labels", () => {
    const eu = (unitLabel: string): JsonStat => ({
      ...META,
      id: ["unit", "geo", "time"],
      size: [1, 1, 1],
      dimension: {
        unit: { label: "Unit of measure", category: { index: { U: 0 }, label: { U: unitLabel } } },
        geo: { label: "Geopolitical entity (reporting)", category: { index: { FR: 0 }, label: { FR: "France" } } },
        time: { label: "Time", category: { index: { "2024": 0 }, label: { "2024": "2024" } } },
      },
      value: [112.6],
    });
    const unitOfLabel = (l: string) => inferUnit(eu(l), cellsOf(eu(l))[0]).unit;
    // France's government debt (gov_10dd_edpt1) was read as a count, so no comparison could be made.
    assert.equal(unitOfLabel("Percentage of gross domestic product (GDP)"), "procent");
    assert.equal(unitOfLabel("Percentage points"), "procentenheter");
  });
});

describe("fractions round to the nearest spoken fraction", () => {
  const said = (text: string) => parseSwedishNumber(text)!;
  it("reads 'nästan hälften' as anything from about 41,7 % up to half", () => {
    assert.deepEqual(fractionBand(said("hälften"))!.map((x) => Math.round(x * 10) / 10), [41.7, 58.3]);
    assert.equal(judge(said("nästan hälften"), 42).verdict, "stämmer"); // Brå's own wording for 42 %
    assert.equal(judge(said("nästan hälften"), 40).verdict, "stämmer_ungefär");
    assert.equal(judge(said("nästan hälften"), 53).verdict, "stämmer_inte");
  });
  it("reads 'var fjärde' as closer to 1/4 than to 1/5 or 1/3", () => {
    assert.equal(judge(said("var fjärde"), 22.6).verdict, "stämmer");
    assert.equal(judge(said("var fjärde"), 29).verdict, "stämmer");
    assert.notEqual(judge(said("var fjärde"), 30).verdict, "stämmer");
    assert.equal(judge(said("drygt var fjärde"), 24).verdict, "stämmer_ungefär");
  });
  it("leaves bounds, plain percentages and other units alone", () => {
    assert.equal(fractionBand(said("25 procent")), null);
    assert.equal(judge(said("över hälften"), 45).verdict, "stämmer_inte");
    assert.equal(judge(said("25 procent"), 29).verdict, "stämmer_inte");
  });
  it("says in the explanation that the fraction is a rounding", () => {
    assert.ok(judge(said("nästan hälften"), 42).band);
    assert.equal(judge(said("nästan hälften"), 49.5).band, undefined);
  });
});

describe("comparisons without a figure", () => {
  const tot = cellsOf(DATA).filter((c) => c.coords.Alder.code === "tot15-74"); // 2022 7,5; 2023 7,7; 2024 8,4; 2025 8,7
  const at = (y: string) => tot.find((c) => c.coords.Tid.code === y)!;
  const query = (from: string, to: string): StatQuery => ({
    tableId: "TAB1", operation: "absolute_change", complement: false,
    selection: [{ variableCode: "Alder", valueCodes: ["tot15-74"] }, { variableCode: "ContentsCode", valueCodes: ["X"] }, { variableCode: "Tid", valueCodes: [from, to] }],
    metadataNotesSv: [], reasoningSv: "", plannerModel: "test",
  } as StatQuery);
  const comp = (from: string, to: string): Computation => ({
    tableId: "scb:TAB1", sourceId: "scb", sourceShort: "SCB", tableLabel: META.label, tableUrl: "", scbUnit: "procent", scale: 1,
    cells: [at(from), at(to)], result: at(to).value! - at(from).value!, resultUnit: "procent", traceSv: [], tableUpdated: META.updated, retrievedAt: "", cacheKeys: [],
  });
  const none: Probes = { series: null, byDim: [], cacheKeys: [] };
  const claim = (direction: "upp" | "ned", numberText: string) => ({ direction, numberText, claimType: "comparison" } as never);

  it("judges the direction from the earlier period to the later", () => {
    const up = compareDirection(claim("upp", "högre nu än 2022"), query("2022", "2025"), META, comp("2022", "2025"), none, "2026-03-01");
    assert.equal(up.verdict, "stämmer");
    assert.match(up.explanationSv, /7,5 procent \(2022\) och 8,7 procent \(2025\), en ökning/);
    const down = compareDirection(claim("ned", "lägre nu än 2022"), query("2022", "2025"), META, comp("2022", "2025"), none, "2026-03-01");
    assert.equal(down.verdict, "stämmer_inte");
    assert.equal(down.errorType, "fel_riktning");
  });
  it("orders the periods itself when the planner gave them backwards", () => {
    assert.equal(compareDirection(claim("upp", "högre nu"), query("2025", "2022"), META, comp("2025", "2022"), none, "2026-03-01").verdict, "stämmer");
  });
  it("reads a change within 1 % of the start as about unchanged", () => {
    const flatComp = { ...comp("2022", "2025"), cells: [{ ...at("2022"), value: 8.7 }, at("2025")] };
    assert.equal(compareDirection(claim("ned", "lägre nu"), query("2022", "2025"), META, flatComp, none, "2026-03-01").verdict, "stämmer_ungefär");
  });
  it("can't judge without a direction", () => {
    assert.equal(compareDirection({ numberText: "annorlunda" } as never, query("2022", "2025"), META, comp("2022", "2025"), none, "2026-03-01").verdict, "ej_kontrollerbar");
  });
});

describe("start periods that reverse the direction", () => {
  it("count only when a third or more of them disagree", () => {
    const sens = [{ result: 1 }, { result: -1 }, { result: -2 }, { result: 0 }];
    assert.equal(oppositeStarts(sens, 1), 2);
    assert.equal(oppositeStarts(sens, -1), null);
    assert.equal(oppositeStarts(sens, 0), null);
  });
});
