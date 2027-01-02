import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MOBILE = join(__dirname, "..");
const { build } = JSON.parse(readFileSync(join(MOBILE, "consumer", "eas.json"), "utf8"));

// Builds are local and a deploy is Pato's ask (Rules §0, MESITA-8221): a workflow file is a way
// for a push to spend Expo credits or reach phones without one.
test.each(["consumer", "wallet", "business"])("no Expo workflow of %s starts by itself, builds or publishes", (app) => {
  const dir = join(MOBILE, app, ".eas/workflows");
  for (const file of existsSync(dir) ? readdirSync(dir) : []) {
    const text = readFileSync(join(dir, file), "utf8");
    expect(text).toMatch(/^on:\n {2}workflow_dispatch: \{\}\n\n/m);
    expect(text).not.toMatch(/type:\s*["']?(build|repack|update|submit|testflight|deploy)\b|\beas(-cli\S*)?\s+(build|update|submit|deploy)/);
  }
});

test("a simulator build is the preview build plus the pair-state constant", () => {
  expect(build.simulator.env).toEqual({ ...build.preview.env, EXPO_PUBLIC_PAIR_STATES: "1" });
});
