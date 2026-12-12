// Stage 7: compare what the speaker said with what SCB's data gives, at the precision the speaker
// used, and when they disagree, look for what the speaker may have meant instead (another period,
// another group, percent for percentage points). All rules here are deterministic.

import { inferUnit, type Probes } from "./compute";
import { formatStatedSv, formatSv, fractionSv, normalizeSv, readFraction } from "./numbers";
import type { JsonStat } from "./stats";
import type { Alternative, Claim, Comparison, Computation, ErrorType, StatedValue, StatQuery, Unit, Verdict } from "./types";

/** Provisional thresholds; freeze after the development set (see DECISIONS.md). */
export const LOOSE_RELATIVE = 0.1;
export const LOOSE_PP_CAP = 2.0;
/** Off by up to 5 % is how people talk about figures, so it still "stämmer". */
export const STRICT_RELATIVE = 0.05;
/** ...but for percentages at most 1 percentage point (5 % of 84 % would be 4 points). */
export const STRICT_PP_CAP = 1.0;

/**
 * The margins around a stated figure. `strict` ("stämmer") is the larger of half a unit of the
 * last stated digit (doubled for "cirka") and 5 % of the figure (at most 1 percentage point for
 * percentages). `loose` ("stämmer ungefär") is the larger of twice the rounding and 10 % (at most
 * 2 points), and never less than `strict`.
 */
export function tolerances(stated: StatedValue): { strict: number; loose: number } {
  let rounding = 0.5 * 10 ** stated.precisionExp;
  if (stated.modifier === "cirka") rounding *= 2;
  const isPct = stated.unit === "procent" || stated.unit === "procentenheter" || stated.unit === "promille";
  const abs = Math.abs(stated.value);
  const relStrict = isPct ? Math.min(STRICT_RELATIVE * abs, STRICT_PP_CAP) : STRICT_RELATIVE * abs;
  const strict = Math.max(rounding, relStrict);
  const relLoose = isPct ? Math.min(LOOSE_RELATIVE * abs, LOOSE_PP_CAP) : LOOSE_RELATIVE * abs;
  const loose = Math.max(2 * rounding, relLoose, strict);
  return { strict, loose };
}

/** Whether two units can be compared, and the factor to bring the stated value into the computed unit. */
export function unitFactor(stated: Unit, computed: Unit): number | null {
  if (stated === computed || stated === "annan") return 1;
  if (computed === "annan") return 1;
  if (stated === "procent" && computed === "procentenheter") return 1; // compared, then diagnosed
  if (stated === "procentenheter" && computed === "procent") return 1;
  if (stated === "promille" && computed === "procent") return 0.1;
  if (stated === "procent" && computed === "promille") return 10;
  return null;
}

/** "fördubblats" as a percent change: 2 gånger = +100 %. */
export function toComputedUnit(stated: StatedValue, computedUnit: Unit): StatedValue | null {
  if (stated.unit === "gånger" && computedUnit === "procent") {
    const value = (stated.value - 1) * 100;
    return { ...stated, value, unit: "procent", precisionExp: Math.max(stated.precisionExp + 2, 0), range: stated.range ? [(stated.range[0] - 1) * 100, (stated.range[1] - 1) * 100] : undefined };
  }
  const f = unitFactor(stated.unit, computedUnit);
  if (f === null) return null;
  if (f === 1) return stated;
  return { ...stated, value: stated.value * f, unit: computedUnit, precisionExp: stated.precisionExp + Math.log10(f), range: stated.range ? [stated.range[0] * f, stated.range[1] * f] : undefined };
}

/** The fractions people say ("var tionde", "var femte", "var fjärde", "var tredje", "hälften", "två av tre", "tre av fyra", "fyra av fem", "nio av tio"), as shares of 1. */
export const SPOKEN_FRACTIONS = [1 / 10, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 4 / 5, 9 / 10];

/**
 * A share said as a fraction is a rounding to the nearest fraction people say: "var fjärde" is right
 * for any share closer to 1/4 than to 1/5 or 1/3. The band in percent, halfway to the next spoken
 * fraction on either side (0 and 100 at the ends); null when the figure wasn't said as a fraction.
 */
export function fractionBand(stated: StatedValue): [number, number] | null {
  if (stated.unit !== "procent" || stated.range) return null;
  const said = readFraction(normalizeSv(stated.text));
  if (!said) return null;
  const f = said.fraction * 100;
  const others = SPOKEN_FRACTIONS.map((x) => x * 100).filter((x) => Math.abs(x - f) > 1e-6);
  const below = Math.max(0, ...others.filter((x) => x < f));
  const above = Math.min(100, ...others.filter((x) => x > f));
  return [(below + f) / 2, (f + above) / 2];
}

/** The verdict for one stated/computed pair, honouring the speaker's qualifier. */
export function judge(stated: StatedValue, computed: number): { verdict: Verdict; strict: number; loose: number; band?: [number, number] } {
  const { strict, loose } = tolerances(stated);
  const s = stated.value;
  const within = (lo: number, hi: number) => computed >= lo && computed <= hi;
  let ok = false;
  let near = false;
  if (stated.range) {
    const [lo, hi] = stated.range;
    ok = within(lo - strict, hi + strict);
    near = within(lo - loose, hi + loose);
  } else {
    switch (stated.modifier) {
      case "drygt":
        // "A bit more than": from the figure itself (allowing a sliver of rounding) up to the loose bound.
        ok = within(s - strict / 5, s + loose);
        near = within(s - loose, s + 2 * loose);
        break;
      case "knappt":
      case "nästan":
        ok = within(s - loose, s + strict / 5);
        near = within(s - 2 * loose, s + loose);
        break;
      case "över":
      case "minst":
        ok = computed >= s - strict;
        near = computed >= s - loose;
        break;
      case "under":
      case "högst":
        ok = computed <= s + strict;
        near = computed <= s + loose;
        break;
      default:
        ok = within(s - strict, s + strict);
        near = within(s - loose, s + loose);
    }
  }
  // A fraction widens the "stämmer" band to the nearest-fraction band ("nästan hälften" from about
  // 41,7 %, up to the fraction itself), never narrows it. Bounds ("över hälften") keep their rule.
  const fb = ok || ["över", "minst", "under", "högst"].includes(stated.modifier) ? null : fractionBand(stated);
  if (fb) {
    let [lo, hi] = fb;
    if (stated.modifier === "nästan" || stated.modifier === "knappt") hi = s + strict / 5;
    if (stated.modifier === "drygt") lo = s - strict / 5;
    if (within(lo, hi)) return { verdict: "stämmer", strict, loose, band: [lo, hi] };
    // "Stämmer ungefär" reaches the usual loose margin beyond the band.
    if (within(lo - loose, hi + loose)) near = true;
  }
  return { verdict: ok ? "stämmer" : near ? "stämmer_ungefär" : "stämmer_inte", strict, loose };
}

/** How many periods either side of the chosen ones count as a plausible mix-up. */
function periodWindow(ds: JsonStat): number {
  const label = (ds.dimension[ds.role?.time?.[0] ?? "Tid"]?.label ?? "").toLowerCase();
  if (/månad/.test(label)) return 6;
  if (/kvartal/.test(label)) return 4;
  return 2;
}

const POPULATION_DIMS = /kön|ålder|region|födelse|land|medborgarskap|utbildning|sektor|näringsgren|civilstånd|bakgrund|hushåll|yrke|typ av/i;
const DEFINITION_DIMS = /tabellinnehåll|arbetskraftstillhörighet|typ av data|mått|prisbas|innehåll/i;

/**
 * Other cells whose value matches the stated figure at strict tolerance: the figure may belong
 * to another period, group or definition.
 */
export function findAlternatives(stated: StatedValue, q: StatQuery, ds: JsonStat, probes: Probes, chosen: Computation): Alternative[] {
  const out: Alternative[] = [];
  const timeDim = ds.role?.time?.[0] ?? "Tid";
  const { strict } = tolerances(stated);
  const matches = (v: number) => Math.abs(v - stated.value) <= strict;
  const chosenTime = q.selection.find((s) => s.variableCode === timeDim)?.valueCodes ?? [];
  const window = periodWindow(ds);

  if (probes.series) {
    const allCells = probes.series.cells;
    const codes = allCells.map((c) => c.coords[timeDim]?.code);
    const near = (code: string) => chosenTime.some((t) => Math.abs(codes.indexOf(code) - codes.indexOf(t)) <= window);
    const cells = allCells.filter((c) => near(c.coords[timeDim]?.code));
    if (q.operation === "level") {
      for (const c of cells) {
        if (c.value === null || chosenTime.includes(c.coords[timeDim]?.code)) continue;
        const u = inferUnit(ds, c);
        const v = c.value * u.scale;
        if (u.unit === chosen.resultUnit && matches(v)) out.push({ dimensionSv: "period", label: c.coords[timeDim].label, value: v });
      }
    } else if (chosenTime.length === 2) {
      // Vary the start period with the end fixed, then the end with the start fixed.
      const byTime = new Map(cells.map((c) => [c.coords[timeDim]?.code, c]));
      const [from, to] = chosenTime;
      const change = (a: number, b: number, scale: number) =>
        q.operation === "percent_change" ? (a === 0 ? null : ((b - a) / a) * 100) : (b - a) * scale;
      const scale = probes.series.unit.scale;
      const toCell = byTime.get(to);
      const fromCell = byTime.get(from);
      for (const c of cells) {
        const code = c.coords[timeDim]?.code;
        if (c.value === null) continue;
        if (code !== from && toCell?.value != null) {
          const v = change(c.value, toCell.value, scale);
          if (v !== null && matches(v)) out.push({ dimensionSv: "startperiod", label: `${c.coords[timeDim].label} → ${toCell.coords[timeDim].label}`, value: v });
        }
        if (code !== to && fromCell?.value != null) {
          const v = change(fromCell.value, c.value, scale);
          if (v !== null && matches(v)) out.push({ dimensionSv: "slutperiod", label: `${fromCell.coords[timeDim].label} → ${c.coords[timeDim].label}`, value: v });
        }
      }
    }
  }
  if (q.operation === "level") {
    for (const p of probes.byDim) {
      const chosenCode = q.selection.find((s) => s.variableCode === p.dim)?.valueCodes[0];
      for (const c of p.cells) {
        if (c.value === null || c.coords[p.dim]?.code === chosenCode) continue;
        const u = inferUnit(ds, c);
        const v = c.value * u.scale;
        if (u.unit === chosen.resultUnit && matches(v)) out.push({ dimensionSv: p.labelSv, label: c.coords[p.dim].label, value: v });
      }
    }
  }
  // Closest first, at most eight.
  return out.sort((a, b) => Math.abs(a.value - stated.value) - Math.abs(b.value - stated.value)).slice(0, 8);
}

/** The same change computed from other start periods near the chosen one. */
/**
 * How many of the nearby start periods give the opposite sign to `sign` (the chosen period's
 * result): when a third or more do, the direction depends on the start chosen.
 */
export function oppositeStarts(sens: { result: number }[], sign: number): number | null {
  if (sign === 0) return null;
  const flips = sens.filter((s) => Math.sign(s.result) !== sign && s.result !== 0).length;
  return flips >= sens.length / 3 ? flips : null;
}

export function sensitivity(q: StatQuery, ds: JsonStat, probes: Probes): Comparison["sensitivity"] {
  if (!probes.series || !["absolute_change", "percent_change", "percentage_point_change"].includes(q.operation)) return null;
  const timeDim = ds.role?.time?.[0] ?? "Tid";
  const [from, to] = q.selection.find((s) => s.variableCode === timeDim)!.valueCodes;
  const cells = probes.series.cells.filter((c) => c.value !== null);
  const codes = cells.map((c) => c.coords[timeDim].code);
  const iFrom = codes.indexOf(from);
  const iTo = codes.indexOf(to);
  if (iFrom < 0 || iTo < 0) return null;
  const toCell = cells[iTo];
  const scale = probes.series.unit.scale;
  const out: { fromLabel: string; result: number }[] = [];
  const span = Math.max(1, iTo - iFrom);
  // Start periods from twice as far back to just before the end.
  for (let i = Math.max(0, iFrom - span); i < iTo; i++) {
    const a = cells[i].value!;
    const b = toCell.value!;
    const r = q.operation === "percent_change" ? (a === 0 ? null : ((b - a) / a) * 100) : (b - a) * scale;
    if (r !== null) out.push({ fromLabel: cells[i].coords[timeDim].label, result: Math.round(r * 100) / 100 });
  }
  if (out.length <= 12) return out.length > 1 ? out : null;
  // Thin a long list to 12 evenly spaced start periods, keeping the chosen one.
  const keep = new Set<number>();
  for (let k = 0; k < 12; k++) keep.add(Math.round((k * (out.length - 1)) / 11));
  const chosenIdx = out.findIndex((o) => o.fromLabel === cells[iFrom].coords[timeDim].label);
  if (chosenIdx >= 0) keep.add(chosenIdx);
  return out.filter((_, i) => keep.has(i));
}

function dimErrorType(dimensionSv: string): ErrorType {
  if (/^(period|startperiod|slutperiod)$/.test(dimensionSv)) return "fel_period";
  if (DEFINITION_DIMS.test(dimensionSv)) return "fel_definition";
  if (POPULATION_DIMS.test(dimensionSv)) return "fel_population";
  return "annan";
}

export function compare(claim: Claim, q: StatQuery, ds: JsonStat, computation: Computation, probes: Probes, speechDate: string): Comparison {
  const stated0 = claim.stated!;
  const stated = toComputedUnit(stated0, computation.resultUnit);
  const revisionPossible = computation.tableUpdated.slice(0, 10) > speechDate;
  const src = computation.sourceShort || "Källan";
  const isRank = q.operation === "rank";
  // A speaker who said "var femte" reads the result best as a fraction too: "15 procent (ungefär var sjunde)".
  const saidFraction = stated0.unit === "procent" && readFraction(normalizeSv(stated0.text)) !== null;
  const asFraction = saidFraction && computation.resultUnit === "procent" ? fractionSv(computation.result) : null;
  const fmtC = isRank ? `plats ${computation.result}` : formatSv(computation.result, computation.resultUnit, 2) + (asFraction ? ` (${asFraction})` : "");
  if (!stated) {
    return {
      verdict: "ej_kontrollerbar",
      errorType: null,
      diff: 0,
      relDiff: null,
      tolerance: 0,
      looseTolerance: 0,
      revisionPossible,
      alternatives: [],
      sensitivity: null,
      explanationSv: `Talaren anger ${formatSv(stated0.value, stated0.unit)} men tabellens värde är i ${computation.resultUnit} (${fmtC}); enheterna kan inte jämföras.`,
    };
  }
  const { verdict, strict, loose, band } = judge(stated, computation.result);
  const diff = computation.result - stated.value;
  const relDiff = computation.result === 0 ? null : Math.abs(diff) / Math.abs(computation.result);
  const fmtS = isRank ? `plats ${stated.value}` : stated === stated0 ? formatStatedSv(stated, 2) : formatSv(stated.value, stated.unit, 2);
  const sens = sensitivity(q, ds, probes);
  let errorType: ErrorType | null = null;
  let alternatives: Alternative[] = [];
  const notes: string[] = [];

  // Percent vs percentage points: the twin reading of the same two cells.
  const pctTwin = (() => {
    if (!["percent_change", "percentage_point_change"].includes(q.operation) || computation.cells.length !== 2) return null;
    const [a, b] = computation.cells.map((c) => c.value!);
    if (q.operation === "percent_change") return (b - a) * computation.scale; // in percentage points when the cells are percentages
    return a === 0 ? null : ((b - a) / a) * 100;
  })();

  // The opposite share: "16 procent saknar behörighet" checked against the 84 procent who have it.
  // An inverted reading is the planner's mistake far more often than the speaker's, so it is never
  // reported as an error. The claim is left for a person to read.
  if (verdict === "stämmer_inte" && computation.resultUnit === "procent" && (q.operation === "level" || q.operation === "share")) {
    const opposite = 100 - computation.result;
    if (judge(stated, opposite).verdict !== "stämmer_inte") {
      return {
        verdict: "ej_kontrollerbar",
        errorType: null,
        diff,
        relDiff,
        tolerance: strict,
        looseTolerance: loose,
        revisionPossible,
        alternatives: [],
        sensitivity: sens,
        explanationSv: `${src}: ${fmtC}; talaren: ${fmtS}. Talarens siffra stämmer med den motsatta andelen (100 − ${formatSv(computation.result, "procent", 2)} = ${formatSv(opposite, "procent", 2)}), så påståendet gäller troligen andelen som ${q.complement ? "har" : "inte har"} egenskapen. Bedöms inte automatiskt.`,
      };
    }
  }
  if (verdict === "stämmer_inte") {
    alternatives = findAlternatives(stated, q, ds, probes, computation);
    if (pctTwin !== null && Math.abs(pctTwin - stated.value) <= strict && inferUnit(ds, computation.cells[1]).unit === "procent") {
      errorType = "procent_procentenhet";
      notes.push(
        q.operation === "percent_change"
          ? `Siffran stämmer som förändring i procentenheter (${formatSv(pctTwin, "procentenheter", 2)}), inte i procent.`
          : `Siffran stämmer som procentuell förändring (${formatSv(pctTwin, "procent", 2)}), inte i procentenheter.`,
      );
    } else if (alternatives.length) {
      errorType = dimErrorType(alternatives[0].dimensionSv);
      notes.push(`Siffran matchar i stället ${alternatives[0].dimensionSv}: ${alternatives[0].label} (${formatSv(alternatives[0].value, computation.resultUnit, 2)}).`);
    } else errorType = "fel_värde";
    if (stated0.unit !== stated.unit) notes.push(`Talarens ${formatSv(stated0.value, stated0.unit)} har räknats om till ${fmtS}.`);
  }
  // "Fler än 400 000" is true of 980 000 too, but a reader should know how far off the bound is.
  if (verdict === "stämmer" && ["över", "minst", "under", "högst"].includes(stated.modifier) && stated.value !== 0) {
    const ratio = computation.result / stated.value;
    if (ratio >= 1.5 || ratio <= 1 / 1.5) notes.push(`Observera: det faktiska värdet är ${formatSv(ratio, "gånger", 1)} talarens gräns; formuleringen underdriver kraftigt (kräver granskning, möjlig vilseledande).`);
  }
  if (sens && verdict !== "ej_kontrollerbar") {
    const sign = Math.sign(computation.result);
    const flips = oppositeStarts(sens, sign);
    if (flips !== null) notes.push(`Riktningen beror på valt startår: ${flips} av ${sens.length} närliggande startperioder ger motsatt tecken (möjlig vald_baslinje, kräver granskning).`);
  }
  if (revisionPossible && verdict !== "stämmer") notes.push(`Tabellen uppdaterades ${computation.tableUpdated.slice(0, 10)}, efter anförandet (${speechDate}); en revidering kan förklara skillnaden.`);

  const head =
    verdict === "stämmer" && band
      ? `${src}: ${fmtC}; talaren: ${fmtS}. Ett bråk är en avrundning: ${formatSv(computation.result, "procent", 2)} ligger närmare ${stated0.text.trim()} än något annat vanligt bråk (${formatSv(band[0], "procent", 1)} till ${formatSv(band[1], "procent", 1)}).`
      : verdict === "stämmer"
      ? `${src}: ${fmtC}; talaren: ${fmtS}. Inom felmarginalen (±${formatSv(strict, stated.unit, 3)}).`
      : verdict === "stämmer_ungefär"
        ? `${src}: ${fmtC}; talaren: ${fmtS}. Utanför felmarginalen (±${formatSv(strict, stated.unit, 3)}) men inom ±${formatSv(loose, stated.unit, 3)}.`
        : `${src}: ${fmtC}; talaren: ${fmtS}. Skillnad ${formatSv(diff, stated.unit, 2)}${relDiff !== null ? ` (${Math.round(relDiff * 100)} %)` : ""}.`;
  return {
    verdict,
    errorType,
    diff,
    relDiff,
    tolerance: strict,
    looseTolerance: loose,
    revisionPossible,
    alternatives,
    sensitivity: sens,
    explanationSv: [head, ...notes].join(" "),
  };
}

/** A change within this share of the starting value reads as "about the same", not up or down. */
export const FLAT_RELATIVE = 0.01;

/**
 * A comparison without a figure ("statsskulden var högre då än nu"): the same cell at two periods,
 * judged on direction only. Same direction is "stämmer"; within FLAT_RELATIVE of the start it is
 * "stämmer ungefär" (about unchanged); the other way is "stämmer inte" (fel_riktning), which goes
 * to the second check like any error.
 */
export function compareDirection(claim: Claim, q: StatQuery, ds: JsonStat, computation: Computation, probes: Probes, speechDate: string): Comparison {
  const src = computation.sourceShort || "Källan";
  const revisionPossible = computation.tableUpdated.slice(0, 10) > speechDate;
  const base = { errorType: null, diff: 0, relDiff: null, tolerance: 0, looseTolerance: 0, revisionPossible, alternatives: [], sensitivity: null };
  if (!claim.direction || computation.cells.length !== 2 || computation.cells.some((c) => c.value === null || !Number.isFinite(c.value))) {
    return { ...base, verdict: "ej_kontrollerbar", explanationSv: "Jämförelsen kunde inte göras: riktningen eller de två värdena saknas." };
  }
  // The cells come as the planner's [from, to]; order them by period so "up" means later is higher.
  const time = q.selection.find((s) => s.valueCodes.length === 2 && s.valueCodes.every((c) => /^\d{4}/.test(c)));
  let [a, b] = computation.cells;
  let [fromCode, toCode] = time ? time.valueCodes : ["", ""];
  if (time && fromCode > toCode) {
    [a, b] = [b, a];
    [fromCode, toCode] = [toCode, fromCode];
  }
  const { unit, scale } = inferUnit(ds, b);
  const va = a.value! * scale;
  const vb = b.value! * scale;
  const rel = va === 0 ? (vb === 0 ? 0 : Infinity) : Math.abs(vb - va) / Math.abs(va);
  const went = rel <= FLAT_RELATIVE ? "flat" : vb > va ? "upp" : "ned";
  const verdict: Verdict = went === claim.direction ? "stämmer" : went === "flat" ? "stämmer_ungefär" : "stämmer_inte";
  const pct = Number.isFinite(rel) ? ` (${formatSv(rel * 100, "procent", 1)})` : "";
  const wentSv = went === "flat" ? `i stort sett oförändrat${pct}` : went === "upp" ? `en ökning${pct}` : `en minskning${pct}`;
  const saidSv = claim.direction === "upp" ? "att det har ökat" : "att det har minskat";
  const notes: string[] = [];
  const sens = sensitivity(q, ds, probes);
  // The probes follow the planner's order of periods, so they are read against its result's sign.
  const flips = sens ? oppositeStarts(sens, Math.sign(computation.result)) : null;
  if (sens && flips !== null) {
    notes.push(`Riktningen beror på valt startår: ${flips} av ${sens.length} närliggande startperioder ger motsatt riktning.`);
  }
  if (revisionPossible && verdict !== "stämmer") notes.push(`Tabellen uppdaterades ${computation.tableUpdated.slice(0, 10)}, efter uttalandet (${speechDate}); en revidering kan förklara skillnaden.`);
  return {
    ...base,
    verdict,
    errorType: verdict === "stämmer_inte" ? "fel_riktning" : null,
    diff: vb - va,
    relDiff: Number.isFinite(rel) ? rel : null,
    sensitivity: sens,
    explanationSv: [`${src}: ${formatSv(va, unit, 2)} ${fromCode ? `(${fromCode}) ` : ""}och ${formatSv(vb, unit, 2)}${toCode ? ` (${toCode})` : ""}, ${wentSv}. Talaren säger ${saidSv} ("${claim.numberText}").`, ...notes].join(" "),
  };
}
