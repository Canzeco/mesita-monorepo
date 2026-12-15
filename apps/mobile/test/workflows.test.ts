import { readFileSync } from "node:fs";
import { join } from "node:path";

// The device workflows are Mesita's (consumer/.eas/workflows).
const ROOT = join(__dirname, "..", "consumer");
const { build } = JSON.parse(readFileSync(join(ROOT, "eas.json"), "utf8"));

// step-end and screens test the simulator builds; deliver publishes to the
// preview channel, which TestFlight phones read.
test.each([
  ["step-end", "simulator"],
  ["screens", "simulator"],
  ["deliver", "preview"],
])("%s runs with the %s profile's own env", (name, profile) => {
  const text = readFileSync(join(ROOT, `.eas/workflows/${name}.yml`), "utf8");
  const env: Record<string, string> = build[profile].env;
  for (const [key, value] of Object.entries(env)) expect(text).toContain(`      ${key}: "${value}"\n`);
  if (!("EXPO_PUBLIC_PAIR_STATES" in env)) expect(text).not.toContain("EXPO_PUBLIC_PAIR_STATES");
});

test("a simulator build is the preview build plus the pair-state constant", () => {
  expect(build.simulator.env).toEqual({ ...build.preview.env, EXPO_PUBLIC_PAIR_STATES: "1" });
});
