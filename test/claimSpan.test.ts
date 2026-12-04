import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markSpans, numberInQuote } from "../lib/claimSpan";

const text = "Inledning. Över 70 procent av svenska folket, och nio av tio lärare, är emot vinst. Slut.";
const quote = "Över 70 procent av svenska folket, och nio av tio lärare, är emot vinst.";
const start = text.indexOf(quote);
const claim = (numberText: string) => ({ claim: { quote, numberText, charStart: start, charEnd: start + quote.length } });

describe("claims sharing a sentence", () => {
  it("marks each claim's number when quotes overlap, so both stay visible", () => {
    const spans = markSpans(text, [claim("Över 70 procent"), claim("nio av tio lärare")]);
    assert.deepEqual(spans.map((s) => text.slice(s.start, s.end)), ["Över 70 procent", "nio av tio lärare"]);
  });
  it("marks the whole quote for a claim alone in its sentence", () => {
    const spans = markSpans(text, [claim("nio av tio lärare")]);
    assert.equal(text.slice(spans[0].start, spans[0].end), quote);
  });
  it("finds the number inside the quote", () => {
    const at = numberInQuote({ quote, numberText: "nio av tio lärare" })!;
    assert.equal(quote.slice(at[0], at[1]), "nio av tio lärare");
    assert.equal(numberInQuote({ quote, numberText: "en miljon" }), null);
  });
});
