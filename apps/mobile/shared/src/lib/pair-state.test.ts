import { readFileSync } from "node:fs";
import { join } from "node:path";

import { forcedFetch, forcedPairState, forcePairState, PAIR_STATES_ON, readPairState } from "@/lib/pair-state";

const builds = ["consumer", "business"].map(
  (app) => [app, JSON.parse(readFileSync(join(__dirname, `../../../${app}/eas.json`), "utf8")).build] as const,
);

test.each(builds.flatMap(([app, build]) => ["preview", "production"].map((profile) => [app, profile, build] as const)))(
  "%s's %s profile (TestFlight, the store) never sets the constant",
  (_app, profile, build) => {
    expect(build[profile].env).not.toHaveProperty("EXPO_PUBLIC_PAIR_STATES");
  },
);

test("without the constant nothing can be forced", () => {
  expect(PAIR_STATES_ON).toBe(false);
  const real = jest.fn();
  expect(forcedFetch(real)).toBe(real);
  expect(readPairState("mesita://pay?pairState=error")).toEqual({
    link: "mesita://pay?pairState=error",
    state: "main",
  });
  expect(forcePairState("error")).toBe(false);
  expect(forcedPairState()).toBe("main");
});
