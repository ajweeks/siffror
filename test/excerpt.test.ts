import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { excerpt, sentenceBounds, showsWhole } from "../lib/excerpt";

const TEXT = "Inledning om vården. Vi satsar 1 miljard kronor på kompetens. Det är mycket.\n\nAndra stycket utan siffror. Hela 80 procent av avdelningarna hade brister. Slut.";
const at = (needle: string): [number, number] => {
  const i = TEXT.indexOf(needle);
  return [i, i + needle.length];
};

describe("excerpts", () => {
  it("widens a span to its whole sentence", () => {
    const [s, e] = at("1 miljard kronor");
    assert.equal(TEXT.slice(...sentenceBounds(TEXT, s, e)), "Vi satsar 1 miljard kronor på kompetens.");
    const q = at("Hela 80 procent av avdelningarna hade brister.");
    assert.equal(TEXT.slice(...sentenceBounds(TEXT, ...q)), "Hela 80 procent av avdelningarna hade brister.");
  });

  it("keeps only the checked sentences, with gaps, and moves the offsets", () => {
    const a = at("Vi satsar 1 miljard kronor på kompetens.");
    const b = at("80 procent");
    const ex = excerpt(TEXT, [a, b]);
    assert.equal(ex.text, "[…]\n\nVi satsar 1 miljard kronor på kompetens.\n\n[…]\n\nHela 80 procent av avdelningarna hade brister.\n\n[…]");
    assert.ok(!ex.text.includes("Inledning") && !ex.text.includes("Andra stycket"));
    const moved = ex.move(...b)!;
    assert.equal(ex.text.slice(...moved), "80 procent");
    assert.equal(ex.text.slice(...ex.move(...a)!), "Vi satsar 1 miljard kronor på kompetens.");
  });

  it("merges claims in the same sentence and shows nothing when nothing was checked", () => {
    const ex = excerpt(TEXT, [at("1 miljard"), at("kompetens")]);
    assert.equal(ex.text.split("[…]").filter((p) => p.trim()).length, 1);
    assert.equal(excerpt(TEXT, []).text, "");
    assert.equal(excerpt(TEXT, [[-1, -1]]).move(-1, -1), null);
  });
});

describe("what the published site shows whole", () => {
  it("shows speeches, press releases, posts and the government's copies whole; excerpts the rest", () => {
    const article = (url: string) => ({ url, source: { kind: "debattartikel" as const, outlet: "Aftonbladet" } });
    assert.equal(showsWhole({ url: "https://data.riksdagen.se/anforande/HE0928-1/html" }), true);
    assert.equal(showsWhole({ url: "", source: { kind: "pressmeddelande", outlet: "S" } }), false);
    assert.equal(showsWhole({ url: "", source: { kind: "debatt", outlet: "SVT" } }), false);
    assert.equal(showsWhole({ url: "", source: { kind: "sociala_medier", outlet: "X" } }), true);
    // The government's own copy is still an article: excerpted like any other.
    assert.equal(showsWhole(article("https://www.regeringen.se/debattartiklar/2025/12/x/")), false);
    assert.equal(showsWhole(article("https://www.aftonbladet.se/debatt/a/x")), false);
    assert.equal(showsWhole(article("https://regeringen.se.example.com/x")), false);
    assert.equal(showsWhole(article("")), false);
  });
});
