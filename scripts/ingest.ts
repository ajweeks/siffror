// Download and normalise speeches: `npx tsx scripts/ingest.ts [2025/26] [--refresh]`
// Without a session: every recent session (FIRST_SESSION to today's). Past sessions' bulk files
// are downloaded once; the current session's is fetched again each time and topped up with the
// speeches the bulk file doesn't hold yet (today's sitting, say), from Riksdagen's list API.
import { ingest, isMemberSpeech, recentSessions, sessionOf, speechesFile } from "../lib/riksdag";

async function main() {
  const named = process.argv.find((a) => /^\d{4}\/\d{2}$/.test(a));
  const refresh = process.argv.includes("--refresh");
  const current = sessionOf(new Date().toISOString().slice(0, 10));
  for (const rm of named ? [named] : recentSessions()) {
    const speeches = await ingest(rm, { refresh: refresh || rm === current, recent: rm === current });
    const members = speeches.filter(isMemberSpeech);
    const byParty: Record<string, number> = {};
    for (const s of members) byParty[s.party] = (byParty[s.party] ?? 0) + 1;
    console.log(`${rm}: ${speeches.length} speeches (${members.length} member speeches with ≥300 chars) written to ${speechesFile(rm)}`);
    console.log("  per party:", byParty);
    console.log("  dates:", speeches[0]?.date, "to", speeches[speeches.length - 1]?.date, "| replies:", speeches.filter((s) => s.replik).length);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
