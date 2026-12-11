// Debate transcripts into speaker turns. Offline.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { debateContext, debateTexts, isPoliticianTurn, parseSpeakerLabel, parseTimestamp, parseTranscript } from "../lib/transcript";

describe("transcripts", () => {
  it("reads timestamps and speaker labels", () => {
    assert.equal(parseTimestamp("01:02:03"), 3723);
    assert.equal(parseTimestamp("02:03"), 123);
    assert.equal(parseTimestamp("00:00:05.500"), 5);
    assert.equal(parseTimestamp("x"), undefined);
    assert.deepEqual(parseSpeakerLabel("Ulf Kristersson (M)"), { speaker: "Ulf Kristersson", party: "M" });
    assert.deepEqual(parseSpeakerLabel("Programledare"), { speaker: "Programledare", party: "-" });
    assert.deepEqual(parseSpeakerLabel("Ebba Busch", { "Ebba Busch": "kd" }), { speaker: "Ebba Busch", party: "KD" });
  });

  it("splits plain transcripts into turns, merging continuations and repeated speakers", () => {
    const turns = parseTranscript(`[00:01:12] Programledare: Välkomna.
[00:01:30] Magdalena Andersson (S): Arbetslösheten har stigit.
Det är regeringens ansvar.
Magdalena Andersson (S): Och mer därtill.
[00:02:45] Ulf Kristersson (M): Det stämmer inte.
Dessutom: ni lämnade efter er ett underskott.`);
    assert.equal(turns.length, 3);
    assert.equal(turns[1].speaker, "Magdalena Andersson");
    assert.equal(turns[1].party, "S");
    assert.equal(turns[1].startSec, 90);
    assert.match(turns[1].text, /regeringens ansvar\.\n\nOch mer därtill/);
    // "Dessutom:" is a word, not a speaker: it labels only one line and has no party or time.
    assert.match(turns[2].text, /Dessutom: ni lämnade/);
  });

  it("reads WebVTT voice tags", () => {
    const turns = parseTranscript(`WEBVTT

00:00:01.000 --> 00:00:04.000
<v Nooshi Dadgostar (V)>Vi vill höja skatten för de rikaste.

00:00:04.000 --> 00:00:06.000
<v Nooshi Dadgostar (V)>Det är rättvist.

00:00:06.000 --> 00:00:09.000
<v Jimmie Åkesson (SD)>Det håller jag inte med om.</v>`);
    assert.equal(turns.length, 2);
    assert.equal(turns[0].text, "Vi vill höja skatten för de rikaste. Det är rättvist.");
    assert.equal(turns[1].party, "SD");
    assert.equal(turns[1].startSec, 6);
  });

  it("makes one text per turn sharing a debate id, with earlier turns as context", () => {
    const turns = parseTranscript("Programledare: Fråga?\nProgramledare: Igen?\nA B (S): " + "Svar. ".repeat(20) + "\nC D (M): " + "Motsvar. ".repeat(20));
    let n = 0;
    const texts = debateTexts(turns, { title: "Partiledardebatt", outlet: "SVT", date: "2026-11-01", url: "" }, "deb_0123456789abcdef", () => `txt_${String(++n).padStart(16, "0")}`);
    assert.equal(texts.length, 3);
    assert.ok(texts.every((t) => t.source?.kind === "debatt" && t.source.debateId === "deb_0123456789abcdef"));
    assert.deepEqual(texts.map(isPoliticianTurn), [false, true, true]);
    const ctx = debateContext(texts[2], texts)!;
    assert.match(ctx, /^Programledare \(-\):/);
    assert.match(ctx, /A B \(S\):/);
    assert.equal(debateContext(texts[0], texts), undefined);
  });
});

describe("numbered voices", async () => {
  const { voices, nameVoices, parseTranscript } = await import("../lib/transcript");
  const raw = "[00:00:01] Speaker 1: Välkomna till debatten.\n\n[00:00:05] Speaker 2: Arbetslösheten har ökat med 100 000.\n\n[00:00:09] Speaker 1: Tack.\n";
  it("lists them with a sample", () => {
    const v = voices(raw);
    assert.deepEqual(v.map((x) => [x.label, x.turns]), [["Speaker 1", 2], ["Speaker 2", 1]]);
  });
  it("refuses to import with a voice unnamed, and parses once all are named", () => {
    assert.deepEqual(nameVoices(raw, { "Speaker 2": "Magdalena Andersson (S)" }).unnamed, ["Speaker 1"]);
    const named = nameVoices(raw, { "Speaker 1": "Programledare", "Speaker 2": "Magdalena Andersson (S)" });
    assert.deepEqual(named.unnamed, []);
    const turns = parseTranscript(named.text);
    assert.deepEqual(turns.map((t) => [t.speaker, t.party]), [["Programledare", "-"], ["Magdalena Andersson", "S"], ["Programledare", "-"]]);
  });
});
