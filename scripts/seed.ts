// Queue a list of texts to check as approved requests (lib/requests.ts), so they show up at /granska
// for the maintainer to fetch and check.
//   npx tsx scripts/seed.ts data/seed/media-2026-12.json
import fs from "node:fs";
import * as sdb from "../lib/db";
import { REQUEST_KINDS } from "../lib/requestLabels";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/seed.ts <file.json>");
  process.exit(1);
}
const { items } = JSON.parse(fs.readFileSync(file, "utf8")) as { items: { kind: string; url: string; speaker?: string; title?: string; note?: string }[] };
let added = 0;
for (const it of items) {
  if (!(REQUEST_KINDS as string[]).includes(it.kind)) throw new Error(`Okänd typ: ${it.kind}`);
  if (sdb.openRequestFor(it.url)) continue;
  const r = sdb.saveRequest({ url: it.url, kind: it.kind, speaker: it.speaker ?? "", note: [it.title, it.note].filter(Boolean).join("\n") });
  sdb.updateRequest(r.id, { status: "godkänd" });
  added++;
}
console.log(`${added} nya förfrågningar, ${items.length - added} fanns redan.`);
