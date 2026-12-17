// Which version of the checking rules produced a verdict, as "MAJOR.MINOR".
//  - MAJOR: a change that can make an existing verdict wrong (a new tolerance, a parsing fix, a
//    stricter source rule). Verdicts from an older major version than the minimum are "stale": they
//    are not shown as errors, are hidden on the published site, and are listed by `npm run recheck`.
//  - MINOR: a change that adds without overturning (a new kind of statement, a new source for
//    statements that were not checked before). Older verdicts stay valid.
// Bump one of them whenever a change can alter verdicts, and say what changed below.
//
// Versions were plain numbers up to 9; 1–7 read as 1.0–7.0, and 8 and 9 (additive) as 7.1 and 7.2.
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

// 7.1 (was 8) a second extraction pass finds statements of fact without a number ("påstående", read on
//    trusted web pages) and rhetorical moves ("retorik", shown only when the second check confirms
//    them); the extractor is told what kind of text it reads (debate article, debate turn, post)

// 7.2 (was 9) SVT and Sveriges Radio join the trusted web sources, for statements of fact only (a figure must
//    still come from whoever produced it)

// 7.3 Kolada (municipal and regional key figures) joins the structured sources; it leads table
//     search only for claims about a municipality, region or county

// 8.0 a statement of several parts ("agaförbudet infördes av Folkpartiet, och sedan avreglerades
//     skolan") is extracted as one statement per part, and a web check says "stämmer" only when
//     every part is supported (an older "stämmer" may rest on half a statement). In a debate,
//     statements by two speakers that contradict each other are checked again together, each with
//     the other in view (lib/contradictions.ts). The second check's "ifrågasatt" no longer assumes
//     the source gave a figure. A share said as a fraction "stämmer" when it is closest to that
//     fraction of those people say ("nästan hälften" from 41,7 %). Comparisons without a figure
//     ("högre då än nu") are checked for direction between two periods (were "ej_kontrollerbar").
//     Kolada leads table search only when the claim's population is local, not its search words.

// 8.1 a Kolada figure judged wrong is tried against the same measure counted another way (home
//     municipality, the school's municipality, municipal or independent schools); a variant that
//     fits becomes an alternative for the second check. Kolada's latest period is the year before
//     its planned next release (was the planned release itself).

// 8.2 Eurostat's English unit labels ("Percentage of gross domestic product (GDP)") read as procent
//     (were "antal", so a percentage claim against a Eurostat table could not be compared and went to
//     the web fallback)

export const PIPELINE_VERSION = "8.2";

/**
 * The oldest major version still shown. Raise it after a major bump once the old verdicts have been
 * checked again (`npm run recheck`), or set SIFFROR_MIN_VERSION. 1 keeps every verdict.
 */
export const MIN_VALID_MAJOR = 1;

export function minValidVersion(): number {
  const env = Number(process.env.SIFFROR_MIN_VERSION);
  return Number.isInteger(env) && env > 0 ? env : MIN_VALID_MAJOR;
}

type Version = number | string | undefined;

/** A stored version as major and minor: absent is 1.0, an old plain number n is n.0 (8 and 9 were 7.1 and 7.2). */
export function parseVersion(v: Version): { major: number; minor: number } {
  if (v === undefined || v === null) return { major: 1, minor: 0 };
  if (typeof v === "number") return v >= 8 ? { major: 7, minor: v - 7 } : { major: v, minor: 0 };
  const [major, minor] = v.split(".").map(Number);
  return { major: major || 1, minor: minor || 0 };
}

/** The major version that produced a verdict. */
export const versionOf = (ev: { version?: Version }) => parseVersion(ev.version).major;

export const isStale = (ev: { version?: Version }, min = minValidVersion()) => versionOf(ev) < min;

/** Evidence as a response carries it: with `stale` set. */
export const markStale = <T extends { version?: Version }>(ev: T, min = minValidVersion()): T & { stale: boolean } => ({ ...ev, stale: isStale(ev, min) });

/**
 * Rows holding evidence, as a response carries them: each evidence marked stale, and on the
 * published site (`drop`) stale ones left out, so an outdated verdict is never shown publicly.
 */
export function presentRows<R extends { evidence: { version?: Version } }>(rows: R[], drop: boolean): R[] {
  const min = minValidVersion();
  return rows.filter((r) => !(drop && isStale(r.evidence, min))).map((r) => ({ ...r, evidence: markStale(r.evidence, min) }));
}
