import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStartingValue, normalizeProposer } from "../lib/extract";
import { formatSv, parseSwedishNumber } from "../lib/numbers";
import { htmlToText, judgeReading, numberForms, previousRiksmote, rankPassages, riksmote, ROW, searchPropositions, searchTiers, toPassages, withNext, type Passage, type Reading } from "../lib/proposals";
import type { Claim, ProposalDocument } from "../lib/types";

const claim = (over: Partial<Claim> = {}): Claim => ({
  claimId: "c_test",
  speechId: "HD093-15",
  quote: "De vill skära ned 10 miljarder på a-kassan.",
  charStart: 0,
  charEnd: 10,
  numberText: "10 miljarder",
  stated: parseSwedishNumber("10 miljarder", { defaultUnit: "kronor" }),
  quantitySv: "anslag till arbetslöshetsförsäkringen",
  populationSv: "Sverige",
  periodSv: "2026",
  comparisonPeriodSv: "",
  claimType: "absolute_change",
  topic: "arbetsmarknad",
  eligible: true,
  notesSv: "",
  searchTermsSv: ["arbetslöshetsförsäkringen", "a-kassa"],
  kind: "förslag",
  proposerSv: "M",
  extractorModel: "test",
  ...over,
});

const TABLE_HTML = `<p><span>Vänsterpartiets viktigaste reformer i budgetmotionen för 2026</span></p>
<p><span>Miljoner kronor</span></p>
<table><tr><td><p>Rädda välfärden</p></td><td></td></tr>
<tr><td><p>Generella statsbidrag</p></td><td><p>8&#xa0;000</p></td></tr>
<tr><td><p>Arbetslös&#xad;hetsförsäkringen</p></td><td><p>1 000</p></td></tr></table>
<p>Barnbidraget bör ökas med totalt 400&nbsp;kronor per månad 2026.</p>`;

const docs: ProposalDocument[] = [{ dokId: "HD022792", typeSv: "Partimotion", title: "En ny regering", designation: "2025/26:3383, av Nooshi Dadgostar m.fl. (V)", date: "2025-10-06", url: "https://example.invalid" }];

describe("riksmöten", () => {
  it("starts a session in September", () => {
    assert.equal(riksmote("2025-09-10"), "2025/26");
    assert.equal(riksmote("2026-06-10"), "2025/26");
    assert.equal(riksmote("1999-12-01"), "1999/00");
    assert.equal(previousRiksmote("2025/26"), "2024/25");
  });
  it("searches propositions for the parties in government on the speech date", () => {
    assert.equal(searchPropositions("M", "2025-12-02"), true);
    assert.equal(searchPropositions("S", "2025-12-02"), false);
    assert.equal(searchPropositions("regeringen", "2025-12-02"), true);
    // The Tidö government as caretaker after the 2026 election, then M, C, KD and L.
    assert.equal(searchPropositions("SD", "2026-11-01"), true);
    assert.equal(searchPropositions("C", "2026-11-01"), false);
    assert.equal(searchPropositions("C", "2026-12-04"), true);
    assert.equal(searchPropositions("SD", "2026-12-04"), false);
    // Before 2022 no government is coded, so propositions are searched for all.
    assert.equal(searchPropositions("S", "2021-11-01"), true);
  });
  it("normalizes the extractor's proposer", () => {
    assert.equal(normalizeProposer("v"), "V");
    assert.equal(normalizeProposer("Regeringen och SD"), "regeringen");
    assert.equal(normalizeProposer("Tidöpartierna"), "regeringen");
    assert.equal(normalizeProposer("de"), "okänd");
  });
});

describe("document text", () => {
  const text = htmlToText(TABLE_HTML);
  it("keeps table rows on one line with their cells, without soft hyphens", () => {
    assert.ok(text.includes(`${ROW}Generella statsbidrag | 8 000`), text);
    assert.ok(text.includes(`${ROW}Arbetslöshetsförsäkringen | 1 000`), text);
    assert.ok(text.includes("400 kronor per månad"));
  });
  it("carries the table's heading into a passage that starts mid-table", () => {
    const passages = toPassages(text, 1, 120);
    const row = passages.find((p) => p.text.includes("Arbetslöshetsförsäkringen | 1 000"))!;
    assert.ok(row.text.includes("Miljoner kronor"), row.text);
  });
  it("ranks the passage holding the figure first", () => {
    const passages: Passage[] = [
      { id: "1.1", doc: 1, text: "Arbetslöshetsförsäkringen ska stärkas. Vi föreslår 18 000 nya platser." },
      { id: "1.2", doc: 1, text: `Miljoner kronor\n${ROW}Arbetslöshetsförsäkringen | 10 000` },
      { id: "1.3", doc: 1, text: "Om skolan." },
    ];
    assert.deepEqual(
      rankPassages(passages, claim()).map((p) => p.id),
      ["1.2", "1.1"],
    );
  });
  it("writes a figure the ways documents do", () => {
    assert.deepEqual(numberForms(claim()).slice(0, 3), ["10 miljard", "10 000", "10 000 miljon"]);
  });
});

describe("judging a reading", () => {
  const passages: Passage[] = [{ id: "1.4", doc: 1, text: `Miljoner kronor\n${ROW}Arbetslöshetsförsäkringen | 8 000\nBarnbidraget bör ökas med totalt 400 kronor per månad 2026.` }];
  const reading = (over: Partial<Reading>): Reading => ({ decision: "hittad", passage_id: "1.4", quote: "Arbetslöshetsförsäkringen | 8 000", figure_text: "8 000", scale: "miljoner", actor_sv: "Moderaterna", scope_sv: "Minskning 2026", reasoning_sv: "", ...over });

  it("scales a table figure by its heading and compares in code", () => {
    const out = judgeReading(claim(), docs, passages, reading({}), "m");
    assert.equal(out.proposal.found?.value, 8e9);
    assert.equal(out.proposal.found?.unit, "kronor");
    assert.equal(out.verdict, "stämmer_inte");
    assert.equal(out.comparison?.errorType, "fel_värde");
    assert.match(out.reasonSv, /^Partimotion 2025\/26:3383 anger 8 miljarder kronor, talaren sa 10 miljarder kronor\./);
  });
  it("agrees when the document states the speaker's figure", () => {
    const c = claim({ quote: "Vi höjer barnbidraget med 400 kronor.", numberText: "400 kronor", stated: parseSwedishNumber("400 kronor") });
    const out = judgeReading(c, docs, passages, reading({ quote: "Barnbidraget bör ökas med totalt 400 kronor per månad 2026.", figure_text: "400 kronor", scale: "ett" }), "m");
    assert.equal(out.verdict, "stämmer");
    assert.equal(out.proposal.found?.value, 400);
  });
  it("never judges on a quote that isn't in the document", () => {
    const out = judgeReading(claim(), docs, passages, reading({ quote: "Arbetslöshetsförsäkringen | 10 000", figure_text: "10 000" }), "m");
    assert.equal(out.verdict, "ej_kontrollerbar");
    assert.equal(out.proposal.found, null);
  });
  it("never judges on a passage that wasn't shown", () => {
    assert.equal(judgeReading(claim(), docs, passages, reading({ passage_id: "9.9" }), "m").verdict, "ej_kontrollerbar");
  });
  it("gives no verdict when the figure covers something else, but shows it", () => {
    const out = judgeReading(claim(), docs, passages, reading({ decision: "annan_omfattning", scope_sv: "Avser hela mandatperioden." }), "m");
    assert.equal(out.verdict, "ej_kontrollerbar");
    assert.equal(out.comparison, null);
    assert.equal(out.proposal.found?.value, 8e9);
  });
  it("treats a missing proposal as uncheckable, not wrong", () => {
    assert.equal(judgeReading(claim(), docs, passages, reading({ decision: "saknas", passage_id: "", quote: "", figure_text: "" }), "m").verdict, "ej_kontrollerbar");
  });
});

describe("ranking words", () => {
  it("matches a-kassan with akassan", () => {
    const passages: Passage[] = [
      { id: "1.1", doc: 1, text: "A-kassan ska bli statlig och anslaget minskas." },
      { id: "1.2", doc: 1, text: "Om skolan och kassan i matbutiken." },
    ];
    assert.equal(rankPassages(passages, claim({ quote: "De vill skära ned på akassan.", quantitySv: "akassan", searchTermsSv: [] }))[0].id, "1.1");
  });
});

describe("neighbouring passages", () => {
  it("adds the passage after each hit, within the same document", () => {
    const all: Passage[] = [
      { id: "1.1", doc: 1, text: "a" },
      { id: "1.2", doc: 1, text: "b" },
      { id: "2.1", doc: 2, text: "c" },
    ];
    assert.deepEqual(withNext(all, [all[1], all[0]]).map((p) => p.id), ["1.2", "1.1"]);
    assert.deepEqual(withNext(all, [all[0]]).map((p) => p.id), ["1.1", "1.2"]);
  });
});

describe("escaped documents", () => {
  it("reads markup that arrives entity-escaped", () => {
    const escaped = TABLE_HTML.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const text = htmlToText(`<div class="doc">${escaped}</div>`);
    assert.ok(text.includes(`${ROW}Generella statsbidrag | 8 000`), text);
    assert.ok(!text.includes("<td"), text);
  });
});

describe("search tiers", () => {
  it("falls back to single words, without the party's name", () => {
    const c = claim({ quantitySv: "skattehöjningar i skuggbudgeten", searchTermsSv: ["skattehöjningar", "skuggbudget Vänsterpartiet", "budgetmotion"], proposerSv: "V" });
    const tiers = searchTiers(c);
    assert.equal(tiers.length, 4);
    assert.ok(!tiers[0][0].includes("Vänsterpartiet"), tiers[0][0]);
    assert.deepEqual(tiers.slice(1), [["skattehöjningar"], ["skuggbudgeten"], ["budgetmotion"]]);
  });
});

describe("öre", () => {
  it("reads öre as hundredths of a krona and writes it back as öre", () => {
    const p = parseSwedishNumber("ett elpristak på 75 öre per kilowattimme")!;
    assert.equal(p.value, 0.75);
    assert.equal(p.unit, "kronor");
    assert.equal(formatSv(p.value, p.unit), "75 öre");
    assert.equal(formatSv(12, "kronor"), "12 kronor");
    assert.equal(parseSwedishNumber("75 öre/kWh")?.value, 0.75);
    assert.equal(parseSwedishNumber("400 kr/mån")?.unit, "kronor");
  });
});

describe("changes in proposals", () => {
  it("marks the starting value of a change, not the proposed value", () => {
    const q = "Man går från 7,4 miljarder till 4 miljarder.";
    assert.equal(isStartingValue(q, "7,4 miljarder"), true);
    assert.equal(isStartingValue(q, "4 miljarder"), false);
    assert.equal(isStartingValue("Från 2026 satsar vi 4 miljarder.", "4 miljarder"), false);
  });
});
