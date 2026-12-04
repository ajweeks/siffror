import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitPassages } from "../lib/extract";
import { cleanText, parseCsv, recordToSpeech, seededRandom, speakerName } from "../lib/riksdag";

describe("riksdag ingest", () => {
  it("turns speech HTML into paragraphs and keeps numbers whole", () => {
    const t = cleanText("<p>Herr talman! Arbetslösheten är 8,7&nbsp;procent.</p><p>Det är 1&#160;200&#160;000 personer &amp; fler.</p>");
    assert.equal(t, "Herr talman! Arbetslösheten är 8,7 procent.\n\nDet är 1 200 000 personer & fler.");
  });
  it("strips titles and party from speaker names", () => {
    assert.equal(speakerName("Arbetsmarknads- och integrationsminister Johan Pehrson (L)"), "Johan Pehrson");
    assert.equal(speakerName("Ardalan Shekarabi (S)"), "Ardalan Shekarabi");
    assert.equal(speakerName("Statsminister Ulf Kristersson (M)"), "Ulf Kristersson");
    assert.equal(speakerName("TALMANNEN"), "TALMANNEN");
  });
  it("parses quoted CSV with embedded commas and newlines", () => {
    const rows = parseCsv('"a","b"\n"1","x, y\nz"\n"2","q""uote"\n');
    assert.deepEqual(rows, [
      ["a", "b"],
      ["1", "x, y\nz"],
      ["2", 'q"uote'],
    ]);
  });
  it("builds a speech record from the JSON export", () => {
    const s = recordToSpeech({ dok_id: "HD0978", anforande_nummer: "20", dok_rm: "2025/26", dok_nummer: "78", dok_datum: "2026-02-25 00:00:00", avsnittsrubrik: "X", kammaraktivitet: null, talare: "A (S)", parti: "S", anforandetext: "<p>Hej</p>", intressent_id: "1", rel_dok_id: null, replik: "Y" })!;
    assert.equal(s.id, "HD0978-20");
    assert.equal(s.date, "2026-02-25");
    assert.equal(s.text, "Hej");
    assert.equal(s.replik, true);
    assert.equal(s.activity, "");
  });
  it("is reproducible from a seed", () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    assert.equal(a(), b());
    assert.equal(a(), b());
  });
});

describe("splitPassages", () => {
  it("cuts at sentence ends and keeps offsets", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Mening nummer ${i} handlar om siffror och statistik i Sverige.`).join(" ");
    const parts = splitPassages(text, 800);
    assert.ok(parts.length >= 3);
    for (const p of parts) {
      assert.equal(text.slice(p.offset, p.offset + p.text.length), p.text);
      assert.ok(p.text.length <= 800);
      assert.ok(/[.!?]$/.test(p.text.trim()));
    }
    assert.equal(parts.map((p) => p.text).join(" "), text);
  });
  it("returns one passage for short text", () => {
    assert.deepEqual(splitPassages("Kort.", 100), [{ text: "Kort.", offset: 0 }]);
  });
});

describe("sessions", () => {
  it("reads the session from a speech id", async () => {
    const { sessionOfId, sessionOf, recentSessions } = await import("../lib/riksdag");
    assert.equal(sessionOfId("HD0912-34"), "2025/26");
    assert.equal(sessionOfId("HE0928-1"), "2026/27");
    assert.equal(sessionOfId("HA091-5"), "2022/23");
    assert.equal(sessionOfId("txt_0123456789abcdef"), null);
    assert.equal(sessionOf("2026-12-04"), "2026/27");
    assert.deepEqual(recentSessions("2026-12-04"), ["2022/23", "2023/24", "2024/25", "2025/26", "2026/27"]);
  });
});
