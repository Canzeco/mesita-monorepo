// pnpm typecheck — the three apps (docs/mobile-app/two-apps.md, MESITA-6832, MESITA-6935).
//
// Expo Router types every href against one route tree, and each app has its
// own: Mesita's consumer/src/app, Mesita Business's business/src/app. So each
// file is held to the tree of the app it belongs to:
//   1. consumer/: the route types of Mesita's tree, for its routes, every
//      shared file (shared/) and the tests (test/).
//   2. business/: the route types of Mesita Business's tree, and an error
//      counts only in Business's own files (business/). The shared files it
//      imports were held to Mesita's tree in step 1; a guest href among them
//      is never on a path Business opens.
//   3. wallet/: the same for Mesita Wallet, whose tree is a part of Mesita's: a
//      shared href its tree lacks is hidden there (lib/app-features.ts). The
//      routes both guest apps have (shared/src/routes, MESITA-8069) are held to
//      this tree too: one that opens a screen Wallet lacks fails here.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const run = (cwd, command, args) => {
  const r = spawnSync(command, args, { cwd, encoding: "utf8", shell: false });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

let failed = false;
for (const [app, own] of [
  ["consumer", null],
  ["business", /^(?!\.\.\/)[^\s].*\(\d+,\d+\): error TS/],
  ["wallet", /^(?!\.\.\/(?!shared\/src\/routes\/))[^\s].*\(\d+,\d+\): error TS/],
]) {
  const cwd = `${root}${app}`;
  const types = run(cwd, "npx", ["expo", "customize", "tsconfig.json"]);
  if (types.status !== 0) {
    console.error(types.out);
    process.exit(1);
  }
  const tsc = run(cwd, "npx", ["tsc", "--noEmit", "-p", "tsconfig.json"]);
  const errors = tsc.out.split("\n").filter((line) => /^[^\s].*\(\d+,\d+\): error TS/.test(line));
  const counted = own ? errors.filter((line) => own.test(line)) : errors;
  if (tsc.status !== 0 && errors.length === 0) {
    console.error(tsc.out);
    failed = true;
  }
  if (counted.length > 0) {
    console.error(`${app}:\n${tsc.out}`);
    failed = true;
  } else {
    console.log(`${app}: types ok${errors.length > counted.length ? ` (${errors.length - counted.length} guest hrefs in shared files, held to Mesita's tree)` : ""}`);
  }
}
process.exit(failed ? 1 : 0);
