import { describe, expect, it } from "vitest";

import {
  chipsFor,
  flowTag,
  flowTagFor,
  CRENUP_STEP_SPECS,
} from "./crenup-steps";

describe("crenup steps", () => {
  it("is nine, Seed through Vectors", () => {
    expect(CRENUP_STEP_SPECS.map((s) => s.key)).toEqual([
      "seed",
      "details",
      "serp",
      "links",
      "social",
      "reviews",
      "images",
      "description",
      "embedding",
    ]);
  });

  it("ONE ladder: the number is the step's, not the flow's", () => {
    // The whole point of MESITA-2027. `details` is 1 to BOTH callers. Create
    // runs the whole ladder 0–8 (MESITA-6926); Rebuild runs 1–8 again.
    expect(chipsFor("create").map((c) => c.label)).toEqual([
      "0 Seed",
      "1 Details",
      "2 Serp",
      "3 Links",
      "4 Social",
      "5 Reviews",
      "6 Images",
      "7 Description",
      "8 Vectors",
    ]);
    expect(chipsFor("enrich").map((c) => c.label)).toEqual([
      "1 Details",
      "2 Serp",
      "3 Links",
      "4 Social",
      "5 Reviews",
      "6 Images",
      "7 Description",
      "8 Vectors",
    ]);
  });

  it("Seed is Create-only; every other step is Create + Rebuild", () => {
    expect(flowTag(["create"])).toBe("Create");
    expect(flowTag(["enrich"])).toBe("Rebuild");
    expect(flowTag(["create", "enrich"])).toBe("Create + Rebuild");
    expect(CRENUP_STEP_SPECS.find((s) => s.key === "seed")?.flows).toEqual([
      "create",
    ]);
    expect(CRENUP_STEP_SPECS.find((s) => s.key === "serp")?.flows).toEqual([
      "create",
      "enrich",
    ]);
    expect(flowTagFor("seed")).toBe("Create");
    expect(flowTagFor("details")).toBe("Create + Rebuild");
    expect(flowTagFor("reviews")).toBe("Create + Rebuild");
    expect(flowTagFor("description")).toBe("Create + Rebuild");
    expect(flowTagFor("embedding")).toBe("Create + Rebuild");
  });
});
