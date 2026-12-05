// One channel per guest (MESITA-5731; spec L1): only src/lib/realtime/ opens a
// Realtime channel. A screen that called `.channel(` itself would add a
// second channel (and a second join per screen) and walk the app towards
// Supabase's connection limits; it listens with useLiveEvent instead. The
// place screen package renders inside this app, so it is held too.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const PLACE_PROFILE = path.resolve(
  __dirname,
  "../../../../../packages/place-profile/src",
);
const HERE = path.resolve(__dirname);
const OPENS_A_CHANNEL = /\.channel\s*\(|\.realtime\s*\.\s*connect\s*\(/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

describe("only lib/realtime opens a Realtime channel", () => {
  it("no file outside src/lib/realtime/ calls .channel(", () => {
    const offenders = [...sourceFiles(SRC), ...sourceFiles(PLACE_PROFILE)]
      .filter((file) => !file.startsWith(HERE + path.sep))
      .filter((file) => OPENS_A_CHANNEL.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("the check sees the one place that does", () => {
    const own = readFileSync(path.join(HERE, "live-channel.ts"), "utf8");
    expect(OPENS_A_CHANNEL.test(own)).toBe(true);
  });
});
