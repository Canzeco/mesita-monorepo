// One channel per guest (MESITA-5814; spec L1): only shared/src/lib/realtime/ opens
// a Realtime channel. A screen that called `.channel(` itself would add a
// second channel and a second join per screen; it listens with useLiveEvent
// instead.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Every source folder of the three apps: shared/src and each app's src.
const ROOT = path.resolve(__dirname, "../../../..");
const SOURCES = ["shared/src", "consumer/src", "business/src", "wallet/src"].map((dir) => path.join(ROOT, dir));
const HERE = path.resolve(__dirname);
const OPENS_A_CHANNEL = /\.channel\s*\(|\.realtime\s*\.\s*connect\s*\(/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test("no file outside shared/src/lib/realtime/ opens a channel", () => {
  const offenders = SOURCES.flatMap(sourceFiles)
    .filter((file) => !file.startsWith(HERE + path.sep))
    .filter((file) => OPENS_A_CHANNEL.test(readFileSync(file, "utf8")))
    .map((file) => path.relative(ROOT, file));
  expect(offenders).toEqual([]);
});

test("the check sees the one place that does", () => {
  expect(OPENS_A_CHANNEL.test(readFileSync(path.join(HERE, "live-channel.ts"), "utf8"))).toBe(true);
});
