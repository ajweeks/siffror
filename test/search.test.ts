// The search box: facets read from the query, fuzzy matching, and the shares' minimum. Offline.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MIN_CHECKED_FOR_RATES, tally, type RecordRow } from "../lib/repository";
import { editDistance, fold, parseQuery, search, termScore, withoutFacet } from "../lib/search";
import { figureDomains } from "../lib/sources";
import type { Evidence, TextSource, Verdict } from "../lib/types";

function row(id: string, o: { speaker: string; party: string; date: string; heading?: string; quote?: string; verdict?: Verdict | null; source?: TextSource }): RecordRow {
  const claim = { claimId: id, speechId: `sp_${id}`, quote: o.quote ?? "Citat", charStart: 0, charEnd: 1, numberText: "", stated: null, quantitySv: "", populationSv: "", periodSv: "", comparisonPeriodSv: "", claimType: "level", topic: "", eligible: true, notesSv: "", searchTermsSv: [], extractorModel: "m" };
  return {
    evidence: { claim, stage: "done", verdict: o.verdict ?? "stämmer", basis: "ingen", reasonSv: "", comparison: null, web: null } as unknown as Evidence,
    verdict: o.verdict === undefined ? "stämmer" : o.verdict,
    labelled: false,
    party: o.party,
    speaker: o.speaker,
    date: o.date,
    heading: o.heading ?? "Rubrik",
    url: "",
    source: o.source,
    runCreatedAt: 0,
  };
}

const ROWS = [
  row("a", { speaker: "Jimmie Åkesson (SD)", party: "SD", date: "2026-10-30", heading: "Om svenskhet", quote: "Svenskhet är inte detsamma som medborgarskap.", source: { kind: "debattartikel", outlet: "Expressen" } }),
  row("b", { speaker: "Magdalena Andersson (S)", party: "S", date: "2026-11-22", heading: "Startpaket", quote: "Inkomstskatten har sänkts för de rikaste.", verdict: "stämmer_inte", source: { kind: "debattartikel", outlet: "Expressen" } }),
  row("c", { speaker: "Ulf Kristersson (M)", party: "M", date: "2026-09-10", heading: "Slutdebatten", quote: "Arbetslösheten har sjunkit.", source: { kind: "debatt", outlet: "SVT", debateId: "deb_1" } }),
  row("d", { speaker: "Ulf Kristersson (M)", party: "M", date: "2025-03-01", heading: "Budgetdebatt", quote: "Arbetslösheten är för hög." }),
];

describe("parseQuery", () => {
  it("reads party codes in capitals and party names, but leaves lower-case one-letter words", () => {
    assert.deepEqual(parseQuery("SD kd moderaterna").facets.map((f) => f.value), ["SD", "KD", "M"]);
    const p = parseQuery("s v");
    assert.equal(p.facets.length, 0);
    assert.deepEqual(p.terms, ["s", "v"]);
  });
  it("reads formats, verdicts and dates", () => {
    const p = parseQuery("debattartiklar fel november 2026 skatt");
    assert.deepEqual(
      p.facets.map((f) => [f.type, f.label]),
      [
        ["format", "Debattartikel"],
        ["verdict", "Fel"],
        ["date", "november 2026"],
      ],
    );
    assert.deepEqual(p.terms, ["skatt"]);
    assert.equal(parseQuery("2026-11-30").facets[0].value, "2026-11-30");
    assert.equal(parseQuery("riksdagen").facets[0].value, "riksdag");
  });
  it("removes one facet, multi-word ones whole", () => {
    const q = "SD november 2026 skatt";
    const p = parseQuery(q);
    assert.equal(withoutFacet(q, p.facets[1]), "SD skatt");
    assert.equal(withoutFacet(q, p.facets[0]), "november 2026 skatt");
  });
});

describe("fuzzy matching", () => {
  it("folds case and diacritics", () => assert.equal(fold("Åkesson Ölund"), "akesson olund"));
  it("counts transpositions as one edit", () => {
    assert.equal(editDistance("andresson", "andersson", 2), 1);
    assert.equal(editDistance("abc", "xyz", 1), 2);
  });
  it("scores prefixes, compound parts and typos, and nothing else", () => {
    assert.equal(termScore("arbetslos", "arbetsloshet"), 0.9);
    assert.ok(termScore("skatt", "inkomstskatten") > 0);
    assert.ok(termScore("anderson", "andersson") > 0);
    assert.equal(termScore("bil", "cykel"), 0);
    assert.equal(termScore("sd", "sv"), 0, "no typos in short words");
  });
});

describe("search", () => {
  it("finds a person despite a typo and missing å", () => {
    const r = search("akeson", ROWS);
    assert.equal(r.people[0]?.name, "Jimmie Åkesson");
    assert.equal(r.statements[0]?.evidence.claim.claimId, "a");
  });
  it("combines facets and free text", () => {
    assert.deepEqual(search("M arbetslöshet 2026", ROWS).statements.map((s) => s.evidence.claim.claimId), ["c"]);
    assert.equal(search("M slutdebatt", ROWS).texts[0]?.href, "/debatt/deb_1");
  });
  it("finds a word inside a compound and filters by verdict", () => {
    assert.deepEqual(search("skatt fel", ROWS).statements.map((s) => s.evidence.claim.claimId), ["b"]);
    assert.equal(search("skatt stämmer", ROWS).statements.length, 0);
  });
  it("lists the filtered statements, newest first, when only facets are given", () => {
    assert.deepEqual(search("debattartikel", ROWS).statements.map((s) => s.evidence.claim.claimId), ["b", "a"]);
  });
});

describe("shares need a minimum", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => row(`r${i}`, { speaker: "X (S)", party: "S", date: "2026-01-01", verdict: i % 2 ? "stämmer" : "stämmer_inte" }));
  it("withholds shares below the minimum", () => {
    assert.equal(tally(many(MIN_CHECKED_FOR_RATES - 1)).rates, null);
    const t = tally(many(MIN_CHECKED_FOR_RATES));
    assert.ok(t.rates);
    assert.equal(t.rates!.correct + t.rates!.errors, 1);
  });
});

describe("trusted newsrooms", () => {
  it("are not used for figures", () => {
    assert.deepEqual(figureDomains(["scb.se", "svt.se", "sverigesradio.se"]), ["scb.se"]);
  });
});

describe("rules versions", () => {
  it("read old plain numbers and MAJOR.MINOR alike; only a major version can be stale", async () => {
    const { parseVersion, isStale } = await import("../lib/version");
    assert.deepEqual(parseVersion(undefined), { major: 1, minor: 0 });
    assert.deepEqual(parseVersion(6), { major: 6, minor: 0 });
    assert.deepEqual(parseVersion(9), { major: 7, minor: 2 });
    assert.deepEqual(parseVersion("8.3"), { major: 8, minor: 3 });
    assert.equal(isStale({ version: "7.2" }, 7), false);
    assert.equal(isStale({ version: 6 }, 7), true);
  });
});

describe("local claims", () => {
  it("are recognised by word", async () => {
    const { isLocal } = await import("../lib/catalogue");
    assert.equal(isLocal("andel behöriga elever i kommunen"), true);
    assert.equal(isLocal("arbetslöshet 15-74 år i Sverige"), false);
  });
  it("are judged from who the figure covers, not from SCB's words in the search terms", async () => {
    const { periodHints } = await import("../lib/plan");
    const claim = { periodSv: "senaste", comparisonPeriodSv: "2015", populationSv: "Sverige", searchTermsSv: ["folkmängd efter region och år"] } as never;
    assert.deepEqual(periodHints(claim, "2026-06-10"), { year: 2026, fromYear: 2015 });
    const { searchTables } = await import("../lib/catalogue");
    const national = searchTables("folkmängd efter region och år befolkningsförändringar", { local: false, fromYear: 2015, limit: 5 });
    assert.ok(national.every((t) => t.source !== "kolada"), national.map((t) => t.id).join(" "));
  });
});

describe("Kolada variants", () => {
  it("are the same measure counted another way, never another measure", async () => {
    const { variantTables } = await import("../lib/catalogue");
    const ids = variantTables("kolada:N15424", 10).map((t) => t.id);
    assert.ok(ids.includes("kolada:N15428"), ids.join(" ")); // hemkommun for lägeskommun
    assert.ok(ids.includes("kolada:N15436"), ids.join(" ")); // kommunala skolor
    assert.ok(!ids.includes("kolada:N15421"), ids.join(" ")); // another programme
    assert.deepEqual(variantTables("scb:TAB6387"), []);
  });
});
