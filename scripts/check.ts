// Check one speech from the command line and save the evidence bundle.
//   npx tsx scripts/check.ts <speech id>          e.g. HD0912-34
//   npx tsx scripts/check.ts --random <seed>      a random member speech
//   npx tsx scripts/check.ts --search "Pehrson"   list matching speeches
//   npx tsx scripts/check.ts --file a.txt --kind debattartikel [--outlet Aftonbladet] [--url …]
//                                                 any other text; --kind is one of TEXT_KINDS
//                                                 (privat is never shown on the public site);
//                                                 speaker/party/date/heading from flags
// Options: --extractor <model> --planner <model> --reviewer <model|none> --json (print the bundle only)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../lib/paths";
import * as sdb from "../lib/db";
import { llmFromEnv } from "../lib/llm";
import { formatSv } from "../lib/numbers";
import { checkSpeech } from "../lib/pipeline";
import { DEFAULT_REVIEWER } from "../lib/review";
import { getSpeech, sampleSpeeches, searchSpeeches } from "../lib/riksdag";
import type { Evidence, Speech, TextKind } from "../lib/types";
import { ERROR_LABEL, TEXT_KINDS, VERDICT_LABEL } from "../lib/types";

// Next to the database in use: a check against a copy (SIFFROR_DB_PATH) keeps its files with the copy.
const RUNS_DIR = process.env.SIFFROR_DB_PATH ? path.join(path.dirname(path.resolve(process.env.SIFFROR_DB_PATH)), "runs") : path.join(dataDir(), "runs");
export const DEFAULT_EXTRACTOR = "claude-sonnet-5-5";
export const DEFAULT_PLANNER = "claude-opus-5-5";

function flag(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
}

export function printEvidence(ev: Evidence) {
  const c = ev.claim;
  const v = ev.verdict ? VERDICT_LABEL[ev.verdict] : ev.stage;
  console.log(`\n■ ${v.toUpperCase()}${ev.comparison?.errorType && (ev.verdict === "stämmer_inte" || ev.verdict === "vilseledande") ? ` (${ERROR_LABEL[ev.comparison.errorType]})` : ""}${ev.review && ev.review.outcome !== "bekräftad" && ev.verdict !== ev.review.originalVerdict ? ` (${ev.verdict === "ifrågasatt" ? "nedgraderat" : "fel tillbakadraget"} vid granskningen, var ${ev.review.originalVerdict})` : ""}${ev.basis === "webb" ? " [läst på webben]" : ev.basis === "dokument" ? ` [riksdagsdokument, ${ev.proposal?.found?.designation.split(",")[0]}]` : ev.basis === "beräknad" ? ` [beräknad, ${ev.computation?.sourceShort}]` : ""}`);
  console.log(`  "${c.quote}"`);
  console.log(`  Tal: ${c.numberText}${c.stated ? ` → ${formatSv(c.stated.value, c.stated.unit, 2)} [${c.stated.modifier}]` : " (kunde inte tolkas)"} | ${c.quantitySv} | ${c.populationSv} | ${c.periodSv}${c.comparisonPeriodSv ? ` (från ${c.comparisonPeriodSv})` : ""} | ${c.claimType} | ${c.topic}`);
  if (c.kind === "retorik" && c.rhetoric) console.log(`  Retorik: ${c.rhetoric.technique}${c.rhetoric.targetSv ? ` mot ${c.rhetoric.targetSv}` : ""}: ${c.rhetoric.explanationSv}`);
  if (c.kind === "påstående") console.log(`  Påstående: ${c.quantitySv}`);
  if (ev.review) console.log(`  Granskning: ${ev.review.outcome}: ${ev.review.reasonSv}`);
  if (!c.eligible) console.log(`  Ej kontrollerbar enligt extraktorn: ${c.notesSv}`);
  if (ev.query) console.log(`  Tabell: ${ev.query.tableId} ${ev.computation?.tableLabel ?? ""}\n  Fråga: ${ev.query.operation} ${JSON.stringify(ev.query.selection)}${ev.query.denominator ? ` / ${JSON.stringify(ev.query.denominator)}` : ""}`);
  if (ev.query?.reasoningSv) console.log(`  Planerare: ${ev.query.reasoningSv}`);
  if (ev.computation) for (const line of ev.computation.traceSv) console.log(`    ${line}`);
  if (ev.comparison) console.log(`  Bedömning: ${ev.comparison.explanationSv}`);
  if (c.kind === "förslag") console.log(`  Förslag av ${c.proposerSv ?? "okänd"}; sökt i: ${ev.proposal?.documents.map((d) => `${d.typeSv} ${d.designation.split(",")[0]}`).join(", ") || "inga dokument"}`);
  if (ev.proposal?.found) console.log(`  Dokument: "${ev.proposal.found.quote}" → ${ev.proposal.found.figureText}${ev.proposal.found.scale !== 1 ? ` × ${ev.proposal.found.scale}` : ""} | ${ev.proposal.found.scopeSv}`);
  if (ev.proposal?.reasoningSv) console.log(`  Läsare: ${ev.proposal.reasoningSv}`);
  if (ev.web) console.log(`  Webb: ${ev.web.summarySv}${ev.web.correctionSv ? ` Rättelse: ${ev.web.correctionSv}` : ""} (${ev.web.sources.map((s) => s.url).join(", ")})`);
  if (ev.comparison?.alternatives.length) console.log(`  Alternativ: ${ev.comparison.alternatives.map((a) => `${a.dimensionSv}=${a.label} (${formatSv(a.value, ev.computation!.resultUnit, 2)})`).join("; ")}`);
  if (ev.comparison?.sensitivity) console.log(`  Känslighet: ${ev.comparison.sensitivity.map((s) => `${s.fromLabel}: ${s.result}`).join(", ")}`);
  if (ev.reasonSv && !ev.comparison) console.log(`  Skäl: ${ev.reasonSv}`);
  if (ev.error) console.log(`  FEL: ${ev.error}`);
  if (ev.candidates.length && !ev.query) console.log(`  Kandidater: ${ev.candidates.slice(0, 5).map((c) => `${c.id} ${c.label.slice(0, 60)}`).join(" | ")}`);
  console.log(`  ${ev.ms} ms, $${ev.cost.costUsd.toFixed(4)}`);
}

async function main() {
  const search = flag("--search");
  if (search !== null) {
    for (const s of searchSpeeches({ q: search, limit: 40 })) console.log(`${s.id.padEnd(12)} ${s.date} ${s.party.padEnd(3)} ${s.speaker.padEnd(40)} ${s.heading.slice(0, 60)} (${s.text.length} tecken)`);
    return;
  }
  let speech: Speech | null = null;
  const file = flag("--file");
  const seed = flag("--random");
  if (file) {
    const text = fs.readFileSync(file, "utf8");
    const kind = flag("--kind") as TextKind | null;
    if (!kind || !TEXT_KINDS.includes(kind)) {
      console.error(`--kind is required with --file: ${TEXT_KINDS.join(", ")} (privat is never shown on the public site)`);
      process.exit(1);
    }
    speech = {
      // A pasted-text id, as the web app makes them, so the run opens there; the same text keeps its id.
      id: `txt_${crypto.createHash("sha256").update(text).digest("hex").slice(0, 16)}`,
      dokId: "",
      rm: "",
      dokNummer: "",
      date: flag("--date") ?? new Date().toISOString().slice(0, 10),
      heading: flag("--heading") ?? path.basename(file),
      activity: "",
      number: "",
      speaker: flag("--speaker") ?? "Okänd talare",
      party: flag("--party") ?? "-",
      text,
      intressentId: "",
      relDokId: "",
      replik: false,
      url: flag("--url") ?? "",
      source: { kind, outlet: flag("--outlet") ?? "" },
    };
  } else if (seed !== null) {
    speech = sampleSpeeches(1, Number(seed) || 1)[0] ?? null;
  } else {
    const id = process.argv.slice(2).find((a) => /^[A-Z0-9]+-\d+$/.test(a));
    speech = id ? getSpeech(id) : null;
    if (!speech) {
      console.error("Usage: check.ts <speech id> | --random <seed> | --search <text> | --file <path>");
      process.exit(1);
    }
  }
  const llm = llmFromEnv();
  const json = process.argv.includes("--json");
  console.error(`${speech.id}: ${/\([^)]*\)\s*$/.test(speech.speaker) ? speech.speaker : `${speech.speaker} (${speech.party})`}, ${speech.date}, "${speech.heading}", ${speech.text.length} tecken`);
  const models = { extractorModel: flag("--extractor") ?? DEFAULT_EXTRACTOR, plannerModel: flag("--planner") ?? DEFAULT_PLANNER };
  if (file) sdb.saveText(speech);
  // --reviewer none skips the second check on claims judged wrong (for measuring the raw pipeline).
  const reviewerFlag = flag("--reviewer");
  const reviewerModel = reviewerFlag === "none" ? null : (reviewerFlag ?? DEFAULT_REVIEWER);
  const run = sdb.createRun({ speechId: speech.id, ...models });
  const result = await checkSpeech(speech, {
    llm,
    ...models,
    reviewerModel,
    emit: (e) => {
      if (e.type === "claim" && (e.evidence.stage === "done" || e.evidence.stage === "error")) sdb.saveEvidence(run.id, e.evidence);
      if (json) return;
      if (e.type === "extracting") console.error(`  extraherar ${e.passages} avsnitt…`);
      if (e.type === "claim" && e.evidence.stage === "done") printEvidence(e.evidence);
      if (e.type === "claim" && e.evidence.stage === "error") printEvidence(e.evidence);
    },
  });
  sdb.finishRun(run.id, result.usage, result.ms);
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const out = path.join(RUNS_DIR, `${speech.id}.json`);
  fs.writeFileSync(out, JSON.stringify(result, null, 1));
  if (json) console.log(JSON.stringify(result));
  else {
    const counts: Record<string, number> = {};
    for (const ev of result.evidence) counts[ev.verdict ?? ev.stage] = (counts[ev.verdict ?? ev.stage] ?? 0) + 1;
    console.log(`\n${result.evidence.length} påståenden: ${JSON.stringify(counts)} | ${Math.round(result.ms / 1000)} s | $${result.usage.costUsd.toFixed(3)} | sparat i ${out}`);
  }
}

// Run only when called directly: scripts/debate.ts imports printEvidence from here.
if (/check\.ts$/.test(process.argv[1] ?? ""))
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
