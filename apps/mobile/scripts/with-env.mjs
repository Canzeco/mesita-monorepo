// node ../scripts/with-env.mjs <profile> expo … — run from an app's folder
// (consumer/ or business/): runs Expo with that profile's `env` from the
// app's own eas.json, the one source of its public config (shared/src/lib/env.ts).
// The profile wins over the shell: a stray variable never changes what runs.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [profile, command, ...args] = process.argv.slice(2);
const { build } = JSON.parse(readFileSync(join(process.cwd(), "eas.json"), "utf8"));
if (!build[profile]?.env || !command) {
  console.error(`usage: with-env.mjs <${Object.keys(build).join("|")}> <command> [args]`);
  process.exit(1);
}
const env = { ...process.env, ...build[profile].env };
process.exit(spawnSync(command, args, { stdio: "inherit", env }).status ?? 1);
