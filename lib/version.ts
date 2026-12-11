// Which version of the checking rules produced a verdict. Bump PIPELINE_VERSION whenever a change
// can alter verdicts, and say what changed below. Verdicts below the minimum version are "stale":
// they are not shown as errors, are hidden on the published site, and are listed by
// `npm run recheck` for checking again.
//
// 1  everything before versions were recorded (evidence without `version`)
// 2  second check on every error (review.ts), complement shares, 5 % margin,
//    web accusations need a verbatim contradicting quote
// 3  fraction parsing: "var 5:e", "varje femte", "två femtedelar" read as shares (were a bare
//    number, a count or nothing), and a qualifier before a fraction ("nästan var femte") is kept
// 4  proposal claims ("de vill skära ned 10 miljarder på a-kassan") are extracted as eligible and
//    checked against the proposer's motions or the government's propositions (lib/proposals.ts),
//    then the proposer's own website; before, they were "ej_kontrollerbar". Repliker are extracted
//    with the speech they answer as context.
// 5  web verdicts: the checked text republished on the web is not a source for itself, and code
//    judges the source's figure at the usual margins (the stricter of reader and code wins);
//    "öre" is a unit (75 öre = 0,75 kronor); the starting value of a proposed change ("från 7,4
//    miljarder till 4") is not checked as the proposal; document search widens when it finds nothing
// 6  claims the extractor sets aside are never read on the web (a keyword in the extractor's notes
//    used to let some through: "åtta år" of government got "stämmer")
// 7  "ifrågasatt": a web check where a trusted source disagrees but the accusation bar isn't met
//    gives "ifrågasatt" (was "ej_kontrollerbar" or "annan_källa"), after the second check;
//    governments coded after the 2026 election (Tidö as caretaker to 2026-12-03, then M, C, KD, L),
//    which changes whose proposals are searched in propositions

// 8  a second extraction pass finds statements of fact without a number ("påstående", read on
//    trusted web pages) and rhetorical moves ("retorik", shown only when the second check confirms
//    them); the extractor is told what kind of text it reads (debate article, debate turn, post)

// 9  SVT and Sveriges Radio join the trusted web sources, for statements of fact only (a figure must
//    still come from whoever produced it)

export const PIPELINE_VERSION = 9;

/** The default minimum. Raise it, or set SIFFROR_MIN_VERSION, to retire older verdicts. */
export const MIN_VALID_VERSION = 1;

export function minValidVersion(): number {
  const env = Number(process.env.SIFFROR_MIN_VERSION);
  return Number.isInteger(env) && env > 0 ? env : MIN_VALID_VERSION;
}

/** Evidence written before versions were recorded is version 1. */
export const versionOf = (ev: { version?: number }) => ev.version ?? 1;

export const isStale = (ev: { version?: number }, min = minValidVersion()) => versionOf(ev) < min;

/** Evidence as a response carries it: with `stale` set. */
export const markStale = <T extends { version?: number }>(ev: T, min = minValidVersion()): T & { stale: boolean } => ({ ...ev, stale: isStale(ev, min) });

/**
 * Rows holding evidence, as a response carries them: each evidence marked stale, and on the
 * published site (`drop`) stale ones left out, so an outdated verdict is never shown publicly.
 */
export function presentRows<R extends { evidence: { version?: number } }>(rows: R[], drop: boolean): R[] {
  const min = minValidVersion();
  return rows.filter((r) => !(drop && isStale(r.evidence, min))).map((r) => ({ ...r, evidence: markStale(r.evidence, min) }));
}
