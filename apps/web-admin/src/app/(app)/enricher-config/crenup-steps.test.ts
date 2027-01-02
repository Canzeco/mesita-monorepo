import { describe, expect, it } from "vitest";

import {
  chipsFor,
  CRENUP_STEP_SPECS,
} from "./crenup-steps";

describe("crenup steps", () => {
  it("is eight, Seed through Description", () => {
    expect(CRENUP_STEP_SPECS.map((s) => s.key)).toEqual([
      "seed",
      "details",
      "serp",
      "links",
      "social",
      "reviews",
      "images",
      "description",
    ]);
  });

  it("ONE ladder: the number is the step's, not the flow's", () => {
    // The whole point of MESITA-2027. `details` is 1 to BOTH callers. Create
    // runs the whole ladder 0–7 (MESITA-6926); Rebuild runs 1–7 again.
    expect(chipsFor("create").map((c) => c.label)).toEqual([
      "0 Seed",
      "1 Details",
      "2 Serp",
      "3 Links",
      "4 Social",
      "5 Reviews",
      "6 Images",
      "7 Description",
    ]);
    expect(chipsFor("enrich").map((c) => c.label)).toEqual([
      "1 Details",
      "2 Serp",
      "3 Links",
      "4 Social",
      "5 Reviews",
      "6 Images",
      "7 Description",
    ]);
  });

  it("Seed is Create-only; every other step is Create + Rebuild", () => {
    expect(CRENUP_STEP_SPECS.find((s) => s.key === "seed")?.flows).toEqual([
      "create",
    ]);
    expect(CRENUP_STEP_SPECS.find((s) => s.key === "serp")?.flows).toEqual([
      "create",
      "enrich",
    ]);
  });
});
