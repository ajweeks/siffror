// The sources the checker may use, in two tiers. Structured sources have an API the pipeline can
// query cell by cell, so verdicts rest on arithmetic over official numbers. Trusted web sources are
// the only domains the web-search fallback may cite when no structured table covers a claim; those
// verdicts are the model's reading of a page, and the viewer says so. Both lists are shown on the
// About page and can be switched on and off per request.

export type SourceKind = "pxweb2" | "pxweb1" | "eurostat" | "kolada" | "riksdagen";

export interface StructuredSource {
  id: string;
  kind: SourceKind;
  name: string;
  short: string;
  /** Home page for people. */
  url: string;
  /** API base. */
  base: string;
  /** For PxWeb v1: the database ids to walk. */
  databases?: string[];
  descriptionSv: string;
  licenseSv: string;
  /** Calls per 10 seconds the client stays under. */
  rate: number;
  enabled: boolean;
}

export interface WebSource {
  domain: string;
  name: string;
  descriptionSv: string;
  enabled: boolean;
  /** A newsroom: cited for statements of fact (what happened, who decided what), never for a figure, which must come from its producer. */
  news?: boolean;
}

export const STRUCTURED_SOURCES: StructuredSource[] = [
  {
    id: "scb",
    kind: "pxweb2",
    name: "Statistiska centralbyrån",
    short: "SCB",
    url: "https://www.statistikdatabasen.scb.se/",
    base: "https://statistikdatabasen.scb.se/api/v2",
    descriptionSv: "Sveriges officiella statistik: befolkning, arbetsmarknad (AKU), priser (KPI), nationalräkenskaper, löner, inkomster, utbildning, bostäder med mera. Cirka 4 300 tabeller.",
    licenseSv: "CC0. Källa anges som \"Källa: SCB\".",
    rate: 24,
    enabled: true,
  },
  {
    id: "fohm",
    kind: "pxweb1",
    name: "Folkhälsomyndigheten",
    short: "FoHM",
    url: "https://www.folkhalsomyndigheten.se/folkhalsorapportering-statistik/statistikdatabaser-och-visualisering/",
    base: "https://fohm-app.folkhalsomyndigheten.se/Folkhalsodata/api/v1/sv",
    databases: ["A_Folkhalsodata"],
    descriptionSv: "Folkhälsodata: levnadsvanor, psykisk hälsa, dödlighet, vaccinationer, ANDTS, hälsoenkäter, nationellt och regionalt.",
    licenseSv: "Öppna data; ange Folkhälsomyndigheten som källa.",
    rate: 10,
    enabled: true,
  },
  {
    id: "konj",
    kind: "pxweb1",
    name: "Konjunkturinstitutet",
    short: "KI",
    url: "https://www.konj.se/statistik.html",
    base: "https://statistik.konj.se/PxWeb/api/v1/sv",
    databases: ["KonjBar"],
    descriptionSv: "Konjunkturbarometern: företagens och hushållens förväntningar, barometerindikatorn, inflationsförväntningar.",
    licenseSv: "Öppna data; ange Konjunkturinstitutet som källa.",
    rate: 10,
    enabled: true,
  },
  {
    id: "eurostat",
    kind: "eurostat",
    name: "Eurostat",
    short: "Eurostat",
    url: "https://ec.europa.eu/eurostat/databrowser/",
    base: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data",
    descriptionSv: "EU:s statistikbyrå: jämförelser mellan medlemsländer (arbetslöshet, inflation HIKP, BNP, statsskuld, befolkning, asyl). Ett urval dataset; metadata på engelska.",
    licenseSv: "CC BY 4.0. Källa anges som \"Eurostat\".",
    rate: 10,
    enabled: true,
  },
  {
    id: "kolada",
    kind: "kolada",
    name: "Kolada (RKA)",
    short: "Kolada",
    url: "https://www.kolada.se/",
    base: "https://api.kolada.se/v3",
    descriptionSv: "Nyckeltal för alla kommuner och regioner: skola, vård, omsorg, ekonomi, arbetsmarknad, befolkning. Cirka 6 000 nyckeltal, de flesta från SCB och andra myndigheter.",
    licenseSv: "Öppna data; ange Kolada och den ursprungliga källan.",
    rate: 10,
    enabled: true,
  },
];

/**
 * Riksdagen's documents (motions, propositions): where parties and the government state their
 * proposals. Proposal claims are read here (lib/proposals.ts). Not a statistics database, so it is
 * kept out of STRUCTURED_SOURCES and the table catalogue; only the cache and rate limit use it.
 */
export const RIKSDAGEN_DOCUMENTS: StructuredSource = {
  id: "riksdagen",
  kind: "riksdagen",
  name: "Riksdagens dokument",
  short: "Riksdagen",
  url: "https://www.riksdagen.se/sv/dokument-och-lagar/",
  base: "https://data.riksdagen.se",
  descriptionSv: "Partiernas motioner (budgetmotioner, partimotioner och kommittémotioner) och regeringens propositioner, med budgetpropositionen. Här läses påståenden om vad ett parti eller regeringen föreslår.",
  licenseSv: "Öppna data; ange Sveriges riksdag som källa.",
  rate: 5,
  enabled: true,
};

/**
 * Party websites, cited only for claims about that party's own proposals (election manifestos,
 * budget alternatives outside the Riksdag). Never for statistics: a party is the authority on what
 * it proposes, not on how many people are unemployed.
 */
export const PARTY_SITES: Record<string, { domain: string; name: string }> = {
  S: { domain: "socialdemokraterna.se", name: "Socialdemokraterna" },
  M: { domain: "moderaterna.se", name: "Moderaterna" },
  SD: { domain: "sd.se", name: "Sverigedemokraterna" },
  C: { domain: "centerpartiet.se", name: "Centerpartiet" },
  V: { domain: "vansterpartiet.se", name: "Vänsterpartiet" },
  KD: { domain: "kristdemokraterna.se", name: "Kristdemokraterna" },
  L: { domain: "liberalerna.se", name: "Liberalerna" },
  MP: { domain: "mp.se", name: "Miljöpartiet" },
};

/** Eurostat datasets the checker knows, with Swedish labels for retrieval. */
export const EUROSTAT_DATASETS: { code: string; labelSv: string; timeUnit: "Monthly" | "Quarterly" | "Annual" }[] = [
  { code: "une_rt_m", labelSv: "Arbetslöshet i EU-länder efter kön och ålder (procent av arbetskraften, säsongrensad och ej), månad", timeUnit: "Monthly" },
  { code: "une_rt_a", labelSv: "Arbetslöshet i EU-länder efter kön och ålder, år", timeUnit: "Annual" },
  { code: "lfsi_emp_a", labelSv: "Sysselsättningsgrad i EU-länder efter kön och ålder, år", timeUnit: "Annual" },
  { code: "prc_hicp_manr", labelSv: "Inflation HIKP i EU-länder, årlig förändring efter varugrupp (COICOP), månad", timeUnit: "Monthly" },
  { code: "prc_hicp_aind", labelSv: "Inflation HIKP i EU-länder, årsgenomsnitt och årlig förändring, år", timeUnit: "Annual" },
  { code: "tec00115", labelSv: "BNP-tillväxt, real, i EU-länder (procent), år", timeUnit: "Annual" },
  { code: "nama_10_pc", labelSv: "BNP per capita i EU-länder (euro, köpkraftsjusterat), år", timeUnit: "Annual" },
  { code: "gov_10dd_edpt1", labelSv: "Offentlig skuld och underskott i EU-länder (procent av BNP, miljoner euro), år", timeUnit: "Annual" },
  { code: "demo_pjan", labelSv: "Folkmängd 1 januari i EU-länder efter kön och ålder, år", timeUnit: "Annual" },
  { code: "migr_asyappctza", labelSv: "Asylsökande i EU-länder efter medborgarskap, ålder och kön, år", timeUnit: "Annual" },
  { code: "ilc_peps01n", labelSv: "Andel i risk för fattigdom eller social utestängning (AROPE) i EU-länder, år", timeUnit: "Annual" },
  { code: "crim_off_cat", labelSv: "Polisanmälda brott i EU-länder efter brottstyp (antal och per 100 000), år", timeUnit: "Annual" },
  { code: "hlth_cd_asdr2", labelSv: "Dödlighet efter dödsorsak i EU-länder (standardiserad per 100 000), år", timeUnit: "Annual" },
  { code: "educ_uoe_enrt01", labelSv: "Studerande i EU-länder efter utbildningsnivå, år", timeUnit: "Annual" },
  { code: "env_air_gge", labelSv: "Växthusgasutsläpp i EU-länder efter källa, år", timeUnit: "Annual" },
  { code: "earn_nt_net", labelSv: "Nettolöner i EU-länder efter hushållstyp, år", timeUnit: "Annual" },
];

/** Web sites the search fallback may cite. Official statistics and agencies first; no media, no think tanks. */
export const WEB_SOURCES: WebSource[] = [
  { domain: "scb.se", name: "SCB", descriptionSv: "Statistiknyheter, pressmeddelanden och tabeller utanför databasen.", enabled: true },
  { domain: "statistikdatabasen.scb.se", name: "SCB Statistikdatabasen", descriptionSv: "Statistikdatabasens webbsidor.", enabled: true },
  { domain: "riksbank.se", name: "Riksbanken", descriptionSv: "Styrränta, inflationsmål, valutakurser, penningpolitiska rapporter.", enabled: true },
  { domain: "bra.se", name: "Brottsförebyggande rådet", descriptionSv: "Brottsstatistik: anmälda brott, lagförda, NTU.", enabled: true },
  { domain: "arbetsformedlingen.se", name: "Arbetsförmedlingen", descriptionSv: "Registrerad arbetslöshet, inskrivna, prognoser.", enabled: true },
  { domain: "migrationsverket.se", name: "Migrationsverket", descriptionSv: "Asylsökande, uppehållstillstånd, arbetstillstånd.", enabled: true },
  { domain: "skolverket.se", name: "Skolverket", descriptionSv: "Betyg, behörighet, lärare, skolenheter.", enabled: true },
  { domain: "socialstyrelsen.se", name: "Socialstyrelsen", descriptionSv: "Hälso- och sjukvård, socialtjänst, legitimerad personal, dödsorsaker.", enabled: true },
  { domain: "forsakringskassan.se", name: "Försäkringskassan", descriptionSv: "Sjukpenning, sjukfrånvaro, föräldrapenning, assistans.", enabled: true },
  { domain: "pensionsmyndigheten.se", name: "Pensionsmyndigheten", descriptionSv: "Pensioner, garantipension, pensionsålder.", enabled: true },
  { domain: "konj.se", name: "Konjunkturinstitutet", descriptionSv: "Prognoser och konjunkturläge.", enabled: true },
  { domain: "esv.se", name: "Ekonomistyrningsverket", descriptionSv: "Statens budget, utfall och prognoser.", enabled: true },
  { domain: "regeringen.se", name: "Regeringskansliet", descriptionSv: "Budgetpropositioner, utredningar (SOU), pressmeddelanden.", enabled: true },
  { domain: "riksdagen.se", name: "Sveriges riksdag", descriptionSv: "Propositioner, betänkanden, riksdagens utredningstjänst.", enabled: true },
  { domain: "folkhalsomyndigheten.se", name: "Folkhälsomyndigheten", descriptionSv: "Folkhälsa, smittskydd, vaccinationer.", enabled: true },
  { domain: "skr.se", name: "Sveriges Kommuner och Regioner", descriptionSv: "Kommunal och regional ekonomi, personal, vårdköer.", enabled: true },
  { domain: "kolada.se", name: "Kolada", descriptionSv: "Nyckeltal för kommuner och regioner.", enabled: true },
  { domain: "trafikverket.se", name: "Trafikverket", descriptionSv: "Trafik, olyckor, infrastruktur.", enabled: true },
  { domain: "naturvardsverket.se", name: "Naturvårdsverket", descriptionSv: "Utsläpp av växthusgaser, miljödata.", enabled: true },
  { domain: "energimyndigheten.se", name: "Energimyndigheten", descriptionSv: "Energianvändning, elproduktion.", enabled: true },
  { domain: "skatteverket.se", name: "Skatteverket", descriptionSv: "Skatter, folkbokföring.", enabled: true },
  { domain: "boverket.se", name: "Boverket", descriptionSv: "Bostadsbyggande, bostadsmarknad.", enabled: true },
  { domain: "tillvaxtanalys.se", name: "Tillväxtanalys", descriptionSv: "Företagande, konkurser, nystartade företag.", enabled: true },
  { domain: "ec.europa.eu", name: "Europeiska kommissionen / Eurostat", descriptionSv: "EU-statistik och kommissionens rapporter.", enabled: true },
  { domain: "oecd.org", name: "OECD", descriptionSv: "Internationella jämförelser.", enabled: true },
  { domain: "who.int", name: "Världshälsoorganisationen", descriptionSv: "Internationell hälsostatistik.", enabled: true },
  { domain: "un.org", name: "FN", descriptionSv: "Internationell statistik, UNHCR, befolkning.", enabled: true },
  { domain: "worldbank.org", name: "Världsbanken", descriptionSv: "Internationella ekonomiska indikatorer.", enabled: true },
  { domain: "svt.se", name: "SVT Nyheter", descriptionSv: "Nyheter om beslut och händelser. Bara för påståenden utan siffror.", enabled: true, news: true },
  { domain: "sverigesradio.se", name: "Sveriges Radio", descriptionSv: "Nyheter om beslut och händelser. Bara för påståenden utan siffror.", enabled: true, news: true },
];

/** The settings a request can carry: which sources to use and whether the web fallback runs. */
export interface SourceSettings {
  structured: string[];
  webDomains: string[];
  webFallback: boolean;
  /** Check proposal claims against Riksdagen's documents (and the proposer's own website, with the web fallback). */
  documents: boolean;
  /** Also find statements of fact without a number, and rhetorical moves (lib/statements.ts). */
  statements: boolean;
}

export const DEFAULT_SOURCE_SETTINGS: SourceSettings = {
  structured: STRUCTURED_SOURCES.filter((s) => s.enabled).map((s) => s.id),
  webDomains: WEB_SOURCES.filter((w) => w.enabled).map((w) => w.domain),
  webFallback: true,
  documents: true,
  statements: true,
};

/** Clamp whatever the browser sent to known ids. */
export function parseSourceSettings(raw: unknown): SourceSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ids = new Set(STRUCTURED_SOURCES.map((s) => s.id));
  const domains = new Set(WEB_SOURCES.map((w) => w.domain));
  const list = (v: unknown, ok: Set<string>, fallback: string[]) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && ok.has(x)) : fallback;
  return {
    structured: list(r.structured, ids, DEFAULT_SOURCE_SETTINGS.structured),
    webDomains: list(r.webDomains, domains, DEFAULT_SOURCE_SETTINGS.webDomains),
    webFallback: typeof r.webFallback === "boolean" ? r.webFallback : true,
    documents: typeof r.documents === "boolean" ? r.documents : true,
    statements: typeof r.statements === "boolean" ? r.statements : true,
  };
}

const NEWS_DOMAINS = new Set(WEB_SOURCES.filter((w) => w.news).map((w) => w.domain));
/** The trusted domains a figure may be checked against: everything but the newsrooms. */
export const figureDomains = (domains: string[]) => domains.filter((d) => !NEWS_DOMAINS.has(d));

export const sourceById = (id: string) => STRUCTURED_SOURCES.find((s) => s.id === id) ?? (id === RIKSDAGEN_DOCUMENTS.id ? RIKSDAGEN_DOCUMENTS : undefined);
