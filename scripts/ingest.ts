// Download and normalise one session's speeches: `npx tsx scripts/ingest.ts [2025/26] [--refresh]`
import { ingest, isMemberSpeech, speechesFile } from "../lib/riksdag";

async function main() {

  const rm = process.argv.find((a) => /^\d{4}\/\d{2}$/.test(a)) ?? "2025/26";
  const refresh = process.argv.includes("--refresh");
  const speeches = await ingest(rm, { refresh });
  const members = speeches.filter(isMemberSpeech);
  const byParty: Record<string, number> = {};
  for (const s of members) byParty[s.party] = (byParty[s.party] ?? 0) + 1;
  console.log(`${speeches.length} speeches (${members.length} member speeches with ≥300 chars) written to ${speechesFile(rm)}`);
  console.log("per party:", byParty);
  console.log("dates:", speeches[0]?.date, "to", speeches[speeches.length - 1]?.date);
  console.log("replies:", speeches.filter((s) => s.replik).length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
