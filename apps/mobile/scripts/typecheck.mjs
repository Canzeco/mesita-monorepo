// pnpm typecheck — both apps (docs/mobile-app/two-apps.md, MESITA-6832).
//
// Expo Router types every href against one route tree, and each app has its
// own: Mesita's src/app, Mesita Business's src/app-business. So each file is
// held to the tree of the app it belongs to:
//   1. APP=consumer: the route types of src/app, every file but Business's
//      own (tsconfig.json leaves out src/app-business and src/features/business).
//   2. APP=business: the route types of src/app-business, and an error counts
//      only in Business's own files. The shared files it imports were held to
//      Mesita's tree in step 1; a guest href among them is never on a path
//      Business opens.

import { spawnSync } from "node:child_process";

const run = (app, command, args) => {
  const r = spawnSync(command, args, { encoding: "utf8", env: { ...process.env, APP: app }, shell: false });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

let failed = false;
for (const [app, project, own] of [
  ["consumer", "tsconfig.json", null],
  ["business", "tsconfig.business.json", /^src\/(app-business|features\/business)\//],
]) {
  const types = run(app, "npx", ["expo", "customize", "tsconfig.json"]);
  if (types.status !== 0) {
    console.error(types.out);
    process.exit(1);
  }
  const tsc = run(app, "npx", ["tsc", "--noEmit", "-p", project]);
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
// Leave Mesita's route types in place for the editor.
run("consumer", "npx", ["expo", "customize", "tsconfig.json"]);
process.exit(failed ? 1 : 0);
