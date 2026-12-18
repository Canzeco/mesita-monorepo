import { describe, expect, it } from "vitest";
import { COST_JOBS, DEFAULT_SCHEDULE, apifyMapsUsd, first300Viewers, jobTotal, jobsIn } from "./prices";

describe("published place costs", () => {
  it("pins the four jobs and puts only Create in Fixed", () => {
    expect(jobsIn("fixed").map((j) => j.id)).toEqual(["create"]);
    expect(jobsIn("variable").map((j) => j.id)).toEqual([
      "fast-update",
      "deep-update",
      "enrich",
    ]);
    expect(jobTotal(COST_JOBS.find((j) => j.id === "create")!)).toBe(0.339);
    expect(jobTotal(COST_JOBS.find((j) => j.id === "fast-update")!)).toBe(0.03);
    expect(jobTotal(COST_JOBS.find((j) => j.id === "deep-update")!)).toBe(0.109);
    expect(jobTotal(COST_JOBS.find((j) => j.id === "enrich")!)).toBe(0.303);
  });

  it("Create bills the whole pipeline plus the door prompt; the enrich job is Rebuild (MESITA-6926)", () => {
    const create = COST_JOBS.find((j) => j.id === "create")!;
    const rebuild = COST_JOBS.find((j) => j.id === "enrich")!;
    expect(rebuild.title).toBe("Rebuild");
    expect(rebuild.alsoCalled).toBeUndefined();
    expect(create.lines.map((l) => l.what)).toEqual([
      ...rebuild.lines.map((l) => l.what),
      "Door prompt, gpt-6-luna",
      "Place search, Pro",
      "Place details with popularity, Premium",
    ]);
  });

  it("prices a 100-review Maps run at the per-event rate, not $0.30", () => {
    expect(apifyMapsUsd(0)).toBe(0);
    expect(apifyMapsUsd(100)).toBeCloseTo(0.056, 6);
    expect(apifyMapsUsd(100)).toBeLessThan(0.3);
  });

  it("prices the first 300 viewers without adding Create again", () => {
    expect(first300Viewers()).toEqual({
      fast: 0.87,
      deepUpdate: 0.545,
      enrich: 0.303,
      runs: { fast: 29, deepUpdate: 5, enrich: 1 },
    });
  });

  it("counts the runs from Updation's saved schedule, not the defaults", () => {
    // Rebuild every 100; Fast Update off; Deep Update every 25.
    const { runs } = first300Viewers({
      ...DEFAULT_SCHEDULE,
      fastEnabled: false,
      deepFirst: 25,
      deepEvery: 25,
      enrichEvery: 100,
    });
    // Rebuild at 100, 200, 300 (Create ran the build at 0); Deep Update at
    // 25…300 less those three views.
    expect(runs).toEqual({ fast: 0, deepUpdate: 9, enrich: 3 });
  });
});
