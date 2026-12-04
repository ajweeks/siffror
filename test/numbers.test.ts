import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatStatedSv, formatSv, fractionSv, parseSwedishNumber, precisionExponent } from "../lib/numbers";

const p = (s: string, defaultUnit?: "procent" | "antal") => parseSwedishNumber(s, { defaultUnit });

describe("parseSwedishNumber", () => {
  it("reads decimal commas and percent", () => {
    const v = p("8,7 procent")!;
    assert.equal(v.value, 8.7);
    assert.equal(v.unit, "procent");
    assert.equal(v.precisionExp, -1);
    assert.equal(v.modifier, "exakt");
  });
  it("reads spaced thousands, including non-breaking spaces", () => {
    assert.equal(p("1 200 000 personer")!.value, 1_200_000);
    assert.equal(p("1 200 000 personer")!.unit, "antal");
    assert.equal(p("1.200.000 kronor")!.value, 1_200_000);
  });
  it("applies multipliers", () => {
    assert.equal(p("1,2 miljoner")!.value, 1_200_000);
    assert.equal(p("12,3 miljarder kronor")!.value, 12_300_000_000);
    assert.equal(p("12,3 miljarder kronor")!.unit, "kronor");
    assert.equal(p("300 miljoner kronor")!.value, 300_000_000);
    assert.equal(p("två miljarder")!.value, 2_000_000_000);
    assert.equal(p("5 mdkr")!.value, 5e9);
    assert.equal(p("5 mdkr")!.unit, "kronor");
    assert.equal(p("tio tusen")!.value, 10_000);
  });
  it("reads number words and compounds", () => {
    assert.equal(p("tjugofem procent")!.value, 25);
    assert.equal(p("tvåhundra personer")!.value, 200);
    assert.equal(p("femtiotvå procent")!.value, 52);
    assert.equal(p("en halv miljon")!.value, 500_000);
    assert.equal(p("ett och ett halvt år")!.value, 1.5);
    assert.equal(p("halvannan miljon")!.value, 1_500_000);
    assert.equal(p("en miljon människor")!.value, 1_000_000);
  });
  it("reads fractions and 'x av y' as percent shares", () => {
    assert.equal(p("var tredje")!.value, 33.3);
    assert.equal(p("var tredje")!.unit, "procent");
    assert.equal(p("var fjärde ungdom")!.value, 25);
    assert.equal(p("varannan")!.value, 50);
    assert.equal(p("hälften")!.value, 50);
    assert.equal(p("nio av tio")!.value, 90);
    assert.equal(p("sju av tio svenskar")!.value, 70);
    assert.equal(p("två tredjedelar")!.value, 66.7);
  });
  it("reads doubling words as factors", () => {
    assert.equal(p("fördubblats")!.value, 2);
    assert.equal(p("fördubblats")!.unit, "gånger");
    assert.equal(p("tredubblats")!.value, 3);
    assert.equal(p("halverats")!.value, 0.5);
  });
  it("reads qualifiers", () => {
    assert.equal(p("drygt 8 procent")!.modifier, "drygt");
    assert.equal(p("knappt 8 procent")!.modifier, "knappt");
    assert.equal(p("cirka 8 procent")!.modifier, "cirka");
    assert.equal(p("ca 8 procent")!.modifier, "cirka");
    assert.equal(p("ungefär 8 procent")!.modifier, "cirka");
    assert.equal(p("nästan 8 procent")!.modifier, "nästan");
    assert.equal(p("över 8 procent")!.modifier, "över");
    assert.equal(p("mer än 8 procent")!.modifier, "över");
    assert.equal(p("fler än 100 000 personer")!.modifier, "över");
    assert.equal(p("under 8 procent")!.modifier, "under");
    assert.equal(p("minst 8 procent")!.modifier, "minst");
    assert.equal(p("strax över 8 procent")!.modifier, "drygt");
  });
  it("takes a qualifier from the words before the phrase", () => {
    assert.equal(parseSwedishNumber("70 000", { before: "utvandringen översteg " })!.modifier, "över");
    assert.equal(parseSwedishNumber("70 000", { before: "antalet var ungefär " })!.modifier, "cirka");
    assert.equal(parseSwedishNumber("drygt 70 000", { before: "antalet var ungefär " })!.modifier, "drygt");
  });
  it("reads percentage points and promille", () => {
    assert.equal(p("2 procentenheter")!.unit, "procentenheter");
    assert.equal(p("0,5 procentenhet")!.value, 0.5);
    assert.equal(p("3 promille")!.unit, "promille");
  });
  it("reads ranges", () => {
    const v = p("mellan 8 och 9 procent")!;
    assert.equal(v.value, 8.5);
    assert.deepEqual(v.range, [8, 9]);
    assert.equal(v.unit, "procent");
    assert.deepEqual(p("8-9 procent")!.range, [8, 9]);
    assert.deepEqual(p("8–9 procent")!.range, [8, 9]);
    assert.deepEqual(p("8 till 9 miljoner")!.range, [8_000_000, 9_000_000]);
  });
  it("skips years that aren't figures", () => {
    assert.equal(p("2024 var arbetslösheten 8 procent")!.value, 8);
    assert.equal(p("2024 personer")!.value, 2024);
  });
  it("counts things when a noun follows the number", () => {
    assert.equal(p("30 undersköterskor")!.unit, "antal");
    assert.equal(p("87 läkare")!.unit, "antal");
    assert.equal(p("30 undersköterskor", "procent")!.unit, "procent");
  });
  it("uses a default unit when the phrase has none", () => {
    assert.equal(p("8,7", "procent")!.unit, "procent");
    assert.equal(p("8,7")!.unit, "annan");
  });
  it("returns null when there's no number", () => {
    assert.equal(p("många människor"), null);
    assert.equal(p(""), null);
    assert.equal(p("en arbetslöshet"), null);
  });
});

describe("precisionExponent", () => {
  it("uses decimals for percentages and small numbers", () => {
    assert.equal(precisionExponent(8.7, 1, "procent"), -1);
    assert.equal(precisionExponent(9, 0, "procent"), 0);
    assert.equal(precisionExponent(10, 0, "procent"), 0);
    assert.equal(precisionExponent(120, 0, "procent"), 0);
    assert.equal(precisionExponent(12, 0, "antal"), 0);
  });
  it("treats trailing zeros of large counts as rounding, with at least two significant figures", () => {
    assert.equal(precisionExponent(250_000, 0, "antal"), 4);
    assert.equal(precisionExponent(100_000, 0, "antal"), 4);
    assert.equal(precisionExponent(1_000_000, 0, "antal"), 5);
    assert.equal(precisionExponent(1_200_000, 0, "antal"), 5);
    assert.equal(precisionExponent(1_234_567, 0, "antal"), 0);
    assert.equal(precisionExponent(1_230_000, 0, "antal"), 4);
  });
});

describe("formatSv", () => {
  it("formats Swedish style", () => {
    assert.equal(formatSv(8.7, "procent"), "8,7 procent");
    assert.equal(formatSv(1_200_000, "antal"), "1,2 miljoner");
    assert.equal(formatSv(12_300_000_000, "kronor"), "12,3 miljarder kronor");
    assert.equal(formatSv(250_000, "antal"), "250 000");
    assert.equal(formatSv(2.5, "procentenheter"), "2,5 procentenheter");
  });
});

describe("halves and multiples", () => {
  it("reads 'halva miljonen' as 500 000, not 50 percent", () => {
    assert.equal(p("halva miljon")!.value, 500_000);
    assert.equal(p("den halva miljon som inte har arbete")!.unit, "antal");
    assert.equal(p("en halv miljard kronor")!.value, 500_000_000);
    assert.equal(p("en halv miljard kronor")!.unit, "kronor");
    assert.equal(p("närmare en kvarts miljard kronor")!.value, 250_000_000);
    assert.equal(p("närmare en kvarts miljard kronor")!.modifier, "cirka");
    assert.equal(p("vart elfte barn")!.value, 9.1);
  });
  it("reads 'dubbelt så' and 'tre gånger så' as factors", () => {
    assert.equal(p("dubbelt så hög")!.value, 2);
    assert.equal(p("tre gånger så många")!.value, 3);
    assert.equal(p("2,5 gånger så hög")!.value, 2.5);
    assert.equal(p("hälften så stor")!.value, 0.5);
  });
  it("gives word-form numbers a one-figure tolerance", () => {
    const v = p("en miljon människor")!;
    assert.ok(Math.abs(0.5 * 10 ** v.precisionExp - 50_000) < 1);
    assert.ok(Math.abs(0.5 * 10 ** p("en halv miljon")!.precisionExp - 25_000) < 1);
    assert.equal(p("1 000 000 människor")!.precisionExp, 5);
  });
});

describe("ordinals", () => {
  it("reads rank phrases", () => {
    assert.equal(parseSwedishNumber("tredje högsta")!.value, 3);
    assert.equal(parseSwedishNumber("näst högst")!.value, 2);
    assert.equal(parseSwedishNumber("femte lägsta arbetslösheten")!.value, 5);
    assert.equal(parseSwedishNumber("högst i EU")!.value, 1);
    assert.equal(parseSwedishNumber("den högsta nivån i Norden")!.value, 1);
    assert.equal(parseSwedishNumber("halverades")!.value, 0.5);
  });
});

describe("fractions both ways", () => {
  it("reads every way of saying a fraction", () => {
    for (const [text, value] of [
      ["var femte", 20], ["vart femte", 20], ["varje femte", 20], ["var 5:e", 20], ["var 10:e elev", 10],
      ["en av fem", 20], ["1 av 5", 20], ["en femtedel", 20], ["två femtedelar", 40], ["tre tiondelar", 30],
      ["var tjugonde", 5], ["en kvart", 25], ["varannan", 50], ["hälften", 50], ["två tredjedelar", 66.7],
    ] as const) {
      const v = p(text);
      assert.equal(v?.value, value, text);
      assert.equal(v?.unit, "procent", text);
    }
  });
  it("keeps the qualifier before a fraction", () => {
    assert.equal(p("nästan var femte")!.modifier, "nästan");
    assert.equal(p("drygt var tredje")!.modifier, "drygt");
    assert.equal(p("knappt nio av tio")!.modifier, "knappt");
    assert.equal(parseSwedishNumber("var femte", { before: "där nästan" })!.modifier, "nästan");
  });
  it("does not take multipliers or ranks for shares", () => {
    assert.equal(p("en halv miljon")!.value, 500_000);
    assert.equal(p("halva miljonen")!.value, 500_000);
    assert.equal(p("5:e högsta")!.value, 5);
    assert.equal(p("5:e högsta")!.unit, "annan");
  });
  it("turns a percentage back into the fraction a speaker would say", () => {
    assert.equal(fractionSv(20), "var femte");
    assert.equal(fractionSv(33.3), "var tredje");
    assert.equal(fractionSv(50), "hälften");
    assert.equal(fractionSv(75), "tre av fyra");
    assert.equal(fractionSv(90), "nio av tio");
    assert.equal(fractionSv(15), "ungefär var sjunde");
    assert.equal(fractionSv(99), null);
    assert.equal(fractionSv(0), null);
  });
  it("round-trips: every fraction word parses to a share that formats back to it", () => {
    for (const text of ["var tredje", "var fjärde", "var femte", "var sjätte", "var sjunde", "var åttonde", "var nionde", "var tionde", "var tjugonde", "hälften", "två av tre", "tre av fyra", "nio av tio"]) {
      assert.equal(fractionSv(p(text)!.value), text);
    }
  });
  it("shows the speaker's fraction with its percentage", () => {
    assert.equal(formatStatedSv(p("var femte")!), "var femte (20 procent)");
    assert.equal(formatStatedSv(p("8,7 procent")!), "8,7 procent");
  });
});
