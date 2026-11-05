// Where the app keeps its data. Scripts and the server may run from the siffror directory or from
// the repository root, so the directory is found rather than assumed.

import fs from "node:fs";
import path from "node:path";

let cached: string | null = null;

/** `SIFFROR_DATA_DIR`, else `<siffror>/data` whichever of the cwd or its `siffror/` child holds the app. */
export function dataDir(): string {
  if (cached) return cached;
  const env = process.env.SIFFROR_DATA_DIR;
  if (env) return (cached = path.resolve(env));
  const cwd = process.cwd();
  const here = fs.existsSync(path.join(cwd, "siffror", "package.json")) ? path.join(cwd, "siffror") : cwd;
  return (cached = path.join(here, "data"));
}
