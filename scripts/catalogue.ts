// Build the local catalogue of statistics tables.
//   npm run catalogue                         SCB only, unless the file exists
//   npm run catalogue -- --source fohm,konj,eurostat   add or rebuild other sources
//   npm run catalogue -- --metadata AM,BE,PR,fohm,konj,eurostat --values AM,BE,PR,fohm,konj,eurostat
//   npm run catalogue -- --search "arbetslöshet 15-74 år"
import fs from "node:fs";
import { buildCatalogue, buildValuesIndex, CATALOGUE_FILE, loadCatalogue, prefetchMetadata, searchTables, VALUES_FILE } from "../lib/catalogue";

async function main() {

  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? (args[i + 1] ?? "") : null;
  };

  const sourceArg = flag("--source");
  if (sourceArg || args.includes("--refresh") || !fs.existsSync(CATALOGUE_FILE)) {
    const cat = await buildCatalogue({ refresh: args.includes("--refresh"), sources: sourceArg ? sourceArg.split(",").map((s) => s.trim()).filter(Boolean) : ["scb"] });
    console.log(`${cat.tables.length} tables saved to ${CATALOGUE_FILE} (retrieved ${cat.retrievedAt})`);
  } else {
    const cat = loadCatalogue();
    console.log(`${cat.tables.length} tables in ${CATALOGUE_FILE} (retrieved ${cat.retrievedAt})`);
  }

  const meta = flag("--metadata");
  if (meta) {
    const subjects = meta.split(",").map((s) => s.trim()).filter(Boolean);
    const started = Date.now();
    await prefetchMetadata(subjects, (done, total, id) => {
      if (done % 25 === 0 || done === total) console.log(`metadata ${done}/${total} (${id}) ${Math.round((Date.now() - started) / 1000)}s`);
    });
  }

  const vals = flag("--values");
  if (vals) {
    const idx = await buildValuesIndex(vals.split(",").map((s) => s.trim()).filter(Boolean));
    console.log(`value labels for ${Object.keys(idx).length} tables saved to ${VALUES_FILE}`);
  }

  const q = flag("--search");
  if (q) {
    for (const c of searchTables(q, { limit: 12 })) console.log(c.score.toFixed(2).padStart(7), c.id.padEnd(8), c.label);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
