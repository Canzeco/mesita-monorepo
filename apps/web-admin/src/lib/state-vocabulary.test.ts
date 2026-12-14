import { describe, expect, it } from "vitest";
import {
  BAD_WHEN_TRUE,
  GENERAL_STATE_FACTS,
  REVIEW_STATE_FACTS,
  CRENUP_STEPS,
  crenupFlowTag,
  stepEnriches,
  STATE_FACT_FALSE_TONE,
} from "./state-vocabulary";

describe("state vocabulary", () => {
  it("is six yes/no profile facts plus nine Crenup steps 0–8", () => {
    // The MVP First Stage cut the commercial facts: Verified (MESITA-2106),
    // then Owned · Partnered · Rewards · Mesita Pay · Mesita Credits
    // (MESITA-2115). Stripe came back as one fact (MESITA-3394), then moved
    // to Place States with its seven values (MESITA-3595, docs/atlas/place-states.md).
    expect(GENERAL_STATE_FACTS.map((f) => f.label)).toEqual([
      "Building",
      "Pulsing",
      "Rebuilding",
      "Built",
      "Disabled",
      "Deleted",
    ]);
    expect(REVIEW_STATE_FACTS.map((f) => f.label)).toEqual([
      "Google Found",
      "Instagram Found",
      "Facebook Found",
    ]);
    expect([...BAD_WHEN_TRUE]).toEqual(["building", "disabled", "deleted"]);
    expect(CRENUP_STEPS.map((f) => `${f.n}. ${f.label}`)).toEqual([
      "0. Seed",
      "1. Details",
      "2. Serp",
      "3. Links",
      "4. Social",
      "5. Reviews",
      "6. Images",
      "7. Description",
      "8. Vectors",
    ]);
    expect(CRENUP_STEPS.filter((f) => stepEnriches(f.flows)).map((f) => f.n)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(crenupFlowTag(["create"])).toBe("Create");
    expect(crenupFlowTag(["create", "enrich"])).toBe("Create + Rebuild");
    expect(crenupFlowTag(["enrich"])).toBe("Rebuild");
  });

  it("every general-state false reads rose — no neutral-grey exception (MESITA-1684, decision: Pato)", () => {
    expect(Object.keys(STATE_FACT_FALSE_TONE)).toEqual([]);
  });
});
