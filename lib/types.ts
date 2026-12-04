// Core records for "Stämmer siffrorna?": Riksdag speeches, the numerical claims extracted from
// them, the SCB queries planned for each claim, and the evidence bundle a verdict rests on.
// Field names that end in `Sv` hold Swedish text written for the viewer.

export type Topic = "befolkning" | "arbetsmarknad" | "priser" | "annat";
export const TOPICS: Topic[] = ["befolkning", "arbetsmarknad", "priser", "annat"];

export type ClaimType = "level" | "absolute_change" | "percent_change" | "percentage_point_change" | "ratio" | "share" | "rank";
export const CLAIM_TYPES: ClaimType[] = ["level", "absolute_change", "percent_change", "percentage_point_change", "ratio", "share", "rank"];

/** "ifrågasatt": a trusted web source gives another figure, but the evidence falls short of "stämmer_inte" (webcheck.ts). */
export type Verdict = "stämmer" | "stämmer_ungefär" | "stämmer_inte" | "vilseledande" | "ifrågasatt" | "ej_kontrollerbar" | "annan_källa";
export const VERDICTS: Verdict[] = ["stämmer", "stämmer_ungefär", "stämmer_inte", "vilseledande", "ifrågasatt", "ej_kontrollerbar", "annan_källa"];

export type ErrorType =
  | "fel_värde"
  | "fel_period"
  | "fel_nämnare"
  | "fel_population"
  | "procent_procentenhet"
  | "nominellt_reellt"
  | "fel_definition"
  | "vald_baslinje"
  | "annan";

/** Units a stated figure can carry after parsing. */
export type Unit = "procent" | "procentenheter" | "antal" | "kronor" | "index" | "promille" | "gånger" | "annan";

/** How the speaker qualified the number ("drygt 8 procent", "nästan en miljon"). */
export type Modifier = "exakt" | "cirka" | "drygt" | "knappt" | "nästan" | "över" | "under" | "minst" | "högst";

export interface Speech {
  /** `${dokId}-${number}`: stable across downloads. */
  id: string;
  dokId: string;
  rm: string;
  dokNummer: string;
  /** ISO date of the sitting. */
  date: string;
  heading: string;
  activity: string;
  number: string;
  speaker: string;
  party: string;
  text: string;
  intressentId: string;
  relDokId: string;
  replik: boolean;
  /** Riksdagen's page for the speech; for another text, where it was published (or ""). */
  url: string;
  /** Set for every text that isn't a Riksdag speech: what it is and where it appeared. */
  source?: TextSource;
  /** Set in the published site's responses when `text` holds only the checked sentences (lib/excerpt.ts). */
  excerpt?: boolean;
}

/** Kinds of text besides Riksdag speeches. "privat" (notes, drafts) is never shown on the public site. */
export type TextKind = "debattartikel" | "pressmeddelande" | "sociala_medier" | "tal" | "övrigt" | "privat";
export const TEXT_KINDS: TextKind[] = ["debattartikel", "pressmeddelande", "sociala_medier", "tal", "övrigt", "privat"];
export const TEXT_KIND_LABEL: Record<TextKind, string> = {
  debattartikel: "Debattartikel",
  pressmeddelande: "Pressmeddelande",
  sociala_medier: "Inlägg i sociala medier",
  tal: "Tal eller intervju",
  övrigt: "Annan text",
  privat: "Privat text",
};

export interface TextSource {
  kind: TextKind;
  /** The newspaper, party or account it appeared in ("Aftonbladet", "Socialdemokraterna"), or "". */
  outlet: string;
}

/**
 * Kinds the public site shows whole. A press release is published to be spread, and a post is short
 * and quoted whole by convention; a debate article or an interview belongs to its paper or writer,
 * so only the checked sentences are quoted.
 */
export const FULL_TEXT_KINDS: ReadonlySet<TextKind> = new Set<TextKind>(["pressmeddelande", "sociala_medier"]);

/** Whether a text may be shown on the public site: Riksdag speeches always, other texts unless private or of unknown kind. */
export const isPublicSpeech = (s: Pick<Speech, "id" | "source">) => !s.id.startsWith("txt_") || (!!s.source && s.source.kind !== "privat");

/** A number as the speaker said it, parsed deterministically from the quoted phrase. */
export interface StatedValue {
  /** Normalised value in `unit` (so "1,2 miljoner" is 1200000 antal, "8,7 procent" is 8.7 procent). */
  value: number;
  unit: Unit;
  /** The decimal place the speaker stated to: 1 for "8,7", 0 for "9", -3 for "1 200 000" said as "1,2 miljoner", 5 for "en halv miljon" (= 1 significant figure at 1e5). */
  precisionExp: number;
  modifier: Modifier;
  /** For "mellan 8 och 9 procent" or "8-9 procent": the stated interval; `value` is its midpoint. */
  range?: [number, number];
  /** The phrase this was parsed from. */
  text: string;
}

export interface Claim {
  claimId: string;
  speechId: string;
  /** Verbatim span of the speech. */
  quote: string;
  charStart: number;
  charEnd: number;
  /** Verbatim number phrase inside the quote ("8,7 procent", "nästan en miljon"). */
  numberText: string;
  stated: StatedValue | null;
  /** What's measured, as the speaker put it ("arbetslösheten"). */
  quantitySv: string;
  /** Who or what the figure covers ("ungdomar 15-24 år", "Sverige"). */
  populationSv: string;
  /** Period the figure refers to ("februari 2026", "2024"), as stated or implied. */
  periodSv: string;
  /** For changes: the start period ("sedan 2022", "jämfört med förra året"). */
  comparisonPeriodSv: string;
  claimType: ClaimType;
  topic: Topic;
  /** Whether this is a claim the pipeline could in principle check against SCB. */
  eligible: boolean;
  /** Why not, or other notes from the extractor, in Swedish. */
  notesSv: string;
  /** Terms the extractor suggests for finding the SCB table ("arbetslöshet AKU 15-74 år"). */
  searchTermsSv: string[];
  /**
   * What the figure describes: an outcome in statistics, or a proposal or decision by a party or
   * the government ("V vill höja barnbidraget med 400 kronor"). Absent in older runs: statistik.
   */
  kind?: ClaimKind;
  /** For proposals: whose proposal, as a party code (S, M, SD, …), "regeringen" or "okänd". */
  proposerSv?: string;
  extractorModel: string;
}

export type ClaimKind = "statistik" | "förslag";
export const CLAIM_KINDS: ClaimKind[] = ["statistik", "förslag"];

export interface Selection {
  variableCode: string;
  valueCodes: string[];
}

/** Arithmetic the pipeline performs on fetched cells. */
export type Operation = "level" | "absolute_change" | "percent_change" | "percentage_point_change" | "ratio" | "share" | "rank";

export interface StatQuery {
  tableId: string;
  operation: Operation;
  /**
   * The cells to fetch. For `level`: exactly one cell. For change operations: one cell per
   * period, with the time variable listing [from, to]. For `share` and `ratio`: the numerator
   * cell, with `denominator` giving the denominator cell. For `rank`: `rankOver` names the
   * variable to rank across (all its values are fetched) and `rankTarget` the value to place.
   */
  selection: Selection[];
  denominator?: Selection[];
  rankOver?: string;
  rankTarget?: string;
  /**
   * Report 100 − the percentage instead (level or share of a percentage): "16 procent saknar
   * behörighet" from a table of the share that has it. Computed by code like everything else.
   */
  complement?: boolean;
  /** Notes from the table's metadata that affect the reading (price type, definition changes). */
  metadataNotesSv: string[];
  reasoningSv: string;
  plannerModel: string;
}

/** One fetched cell with its coordinates spelled out. */
export interface Cell {
  /** variableCode → { code, label } */
  coords: Record<string, { code: string; label: string }>;
  value: number | null;
  /** SCB's status marker when the value is missing or special ("..", "-"). */
  status?: string;
}

export interface Computation {
  tableId: string;
  /** Which structured source the table comes from ("scb", "fohm", "eurostat"). */
  sourceId: string;
  sourceShort: string;
  tableLabel: string;
  /** Web page for the table in Statistikdatabasen. */
  tableUrl: string;
  /** The unit SCB gives for the content variable ("procent", "antal", "tusental"). */
  scbUnit: string;
  /** Multiplier applied to SCB's values to reach the claim's unit (1000 for "tusental" to "antal"). */
  scale: number;
  cells: Cell[];
  result: number;
  resultUnit: Unit;
  /** The arithmetic, one step per line, in Swedish. */
  traceSv: string[];
  /** When SCB last updated the table, per its metadata. */
  tableUpdated: string;
  /** When the data was fetched (ISO). */
  retrievedAt: string;
  /** Request hashes of the cached SCB responses used. */
  cacheKeys: string[];
}

export interface Alternative {
  /** What was varied ("period", "ålder", "kön", "tabellinnehåll"). */
  dimensionSv: string;
  label: string;
  value: number;
}

export interface Comparison {
  verdict: Verdict;
  errorType: ErrorType | null;
  /** Computed − stated, in the claim's unit. */
  diff: number;
  /** |diff| / |computed|, or null when computed is 0. */
  relDiff: number | null;
  /** The tolerance that made it `stämmer`, in the claim's unit. */
  tolerance: number;
  /** The looser tolerance for `stämmer_ungefär`. */
  looseTolerance: number;
  /** True when SCB updated the table after the speech, so a revision could explain a mismatch. */
  revisionPossible: boolean;
  /** Other cells the stated figure matches better, if any (what the speaker may have meant). */
  alternatives: Alternative[];
  /** For trend claims: the same change computed from other start periods. */
  sensitivity: { fromLabel: string; result: number }[] | null;
  explanationSv: string;
}

export type Stage = "extracted" | "retrieving" | "planning" | "fetching" | "reviewing" | "done" | "error";

export interface CandidateTable {
  id: string;
  source: string;
  label: string;
  score: number;
}

/** A verdict from the web-search fallback: the model's reading of trusted pages, not arithmetic. */
export interface WebCheck {
  model: string;
  /** litmus verdict mapped to this app's set. */
  verdict: Verdict;
  summarySv: string;
  correctionSv: string;
  confidence: number;
  searches: number;
  sources: {
    url: string;
    title: string;
    /** The page's own wording (see litmus verifyQuote), or "". */
    quote: string;
    stance: "supports" | "contradicts" | "context";
    retrieved: boolean;
    /** True when the model's quote was found word for word on the page. Absent in older runs. */
    quoteVerified?: boolean;
    /** For a PDF, the page the quote is on. */
    page?: number | null;
  }[];
  /** The source's figure as the reader marked it in its summary, parsed and judged by code (absent in older runs). */
  sourceFigure?: { text: string; value: number; unit: Unit; codeVerdict: Verdict; readerVerdict: Verdict } | null;
}

/** A proposal figure read in a Riksdag document (lib/proposals.ts). */
export interface ProposalCheck {
  model: string;
  /** The documents searched, best first. */
  documents: ProposalDocument[];
  /** The document the figure was read in, or null when none stated it. */
  found: (ProposalDocument & {
    /** Verbatim passage containing the figure, verified against the document by code. */
    quote: string;
    figureText: string;
    /** Multiplier declared by a table heading ("Miljoner kronor" = 1e6); 1 for figures in running text. */
    scale: number;
    value: number;
    unit: Unit;
    /** Who proposes it according to the document, and what the figure covers (years, gross or net). */
    actorSv: string;
    scopeSv: string;
  }) | null;
  /** hittad: the figure is there; annan_omfattning: the proposal is there, but its figure covers something else; saknas: not found. */
  decision: "hittad" | "annan_omfattning" | "saknas";
  reasoningSv: string;
}

export interface ProposalDocument {
  dokId: string;
  /** "Partimotion", "Proposition", … */
  typeSv: string;
  title: string;
  /** "2025/26:100", or the motion's author line. */
  designation: string;
  date: string;
  url: string;
}

/** The second check on a claim judged wrong (lib/review.ts). */
export interface Review {
  model: string;
  /** bekräftad: the error stands. underkänd: a fair reading makes the speaker right. osäker: can't tell. */
  outcome: "bekräftad" | "underkänd" | "osäker";
  /** The pipeline's verdict before the review. */
  originalVerdict: Verdict;
  fairReadingSv: string;
  objectionsSv: string[];
  reasonSv: string;
  /** Set when the review call failed (the error is then withdrawn). */
  error?: string;
}

/** Everything a reviewer needs to audit one verdict. */
export interface Evidence {
  /** PIPELINE_VERSION of the rules that produced this (lib/version.ts); absent means 1. */
  version?: number;
  /** Set on responses, never stored: the version is below the minimum, so the verdict needs checking again. */
  stale?: boolean;
  claim: Claim;
  stage: Stage;
  candidates: CandidateTable[];
  query: StatQuery | null;
  computation: Computation | null;
  comparison: Comparison | null;
  /** Verdict when no query was possible (`ej_kontrollerbar`, `annan_källa`) or the pipeline failed. */
  verdict: Verdict | null;
  /** How the verdict was reached: computed from a table, read in a Riksdag document, read from trusted web pages, or neither. */
  basis: "beräknad" | "dokument" | "webb" | "ingen";
  web: WebCheck | null;
  /** For proposal claims: the documents searched and the figure found. Absent in older runs. */
  proposal?: ProposalCheck | null;
  /** Present when the verdict accused the speaker and went to the second check. */
  review?: Review | null;
  reasonSv: string | null;
  error: string | null;
  cost: { inputTokens: number; outputTokens: number; costUsd: number };
  ms: number;
}

/** Events streamed by the check route and printed by the CLI. */
export type SiffrorEvent =
  | { type: "speech"; speech: Speech }
  | { type: "run"; runId: string }
  | { type: "extracting"; passages: number }
  | { type: "claim"; evidence: Evidence }
  | { type: "error"; message: string }
  | { type: "end" };

export const VERDICT_LABEL: Record<Verdict, string> = {
  stämmer: "Stämmer",
  stämmer_ungefär: "Stämmer ungefär",
  stämmer_inte: "Stämmer inte",
  vilseledande: "Vilseledande",
  ifrågasatt: "Ifrågasatt",
  ej_kontrollerbar: "Ej kontrollerbar",
  annan_källa: "Annan källa",
};

export const ERROR_LABEL: Record<ErrorType, string> = {
  fel_värde: "Fel värde",
  fel_period: "Fel period",
  fel_nämnare: "Fel nämnare",
  fel_population: "Fel population",
  procent_procentenhet: "Procent/procentenheter",
  nominellt_reellt: "Nominellt/reellt",
  fel_definition: "Fel definition",
  vald_baslinje: "Vald baslinje",
  annan: "Annat fel",
};
