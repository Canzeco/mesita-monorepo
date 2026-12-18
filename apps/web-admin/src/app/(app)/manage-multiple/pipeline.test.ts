// MVP test rule (MESITA-2600): only the money guard stays; UI pins were removed (MESITA-2601).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { planRun, refusal, type CrenupAction } from "./pipeline";
import { enrichOutcomes } from "./enrich-outcome";

// Keeps the "use server" actions.ts and its supabase-ef import out of the
// graph; the guard below never reaches them.
vi.mock("./actions", () => ({
  createPlacesFromGooglePlaceIds: vi.fn(),
  enrichPlacesAll: vi.fn(),
  searchPlacesByGoogleIds: vi.fn(),
  writePlaces: vi.fn(),
}));

import { mayRun, runConfirm } from "./run-places";

const here = dirname(fileURLToPath(import.meta.url));

describe("a run never reaches verify, partner or plan", () => {
  it("writes only through the batch actions (MESITA-1664)", () => {
    // MESITA-1664 (decision: Pato): a place cannot be made Verified or
    // Partnered from the console, and no run reaches Stripe or stamps
    // enriched_at (MESITA-2730): becoming Enriched is the Rebuild run.
    const run = readFileSync(join(here, "run-places.ts"), "utf8");
    expect(run).toContain("writePlaces");
    expect(readFileSync(join(here, "actions.ts"), "utf8")).toContain("deletePlace(id)");
    for (const word of ["Verified", "Partnered", "setPlaceActive", "setPlacePlan", "stripe", "enriched_at"]) {
      expect(run).not.toContain(word);
    }
  });

  it("sends no quality floor with a Google search", () => {
    const form = readFileSync(join(here, "GoogleForm.tsx"), "utf8");
    expect(form).not.toContain("minRating");
    expect(form).not.toContain("minUserRatingCount");
  });
});

describe("paid, visibility and delete writes never run unconfirmed (MESITA-3942)", () => {
  const ASKED: CrenupAction[] = ["create", "enrich", "reviews-update", "list", "unlist", "delete"];

  it("asks before every write but Fast Update, whatever the count", () => {
    for (const action of ASKED) {
      for (const n of [1, 10, 250]) {
        expect(runConfirm(action, n)).not.toBeNull();
        expect(mayRun(action, n, null)).toBe(false);
      }
      expect(mayRun(action, 10, { typed: "" })).toBe(true);
    }
    expect(mayRun("google-update", 250, null)).toBe(true);
  });

  it("runs Delete past 10 places only on the exact typed count", () => {
    for (const typed of ["", "11", "12abc", "yes"]) expect(mayRun("delete", 12, { typed })).toBe(false);
    expect(mayRun("delete", 12, { typed: " 12 " })).toBe(true);
  });

  it("never runs on no places", () => {
    for (const action of [...ASKED, "google-update" as const]) expect(mayRun(action, 0, { typed: "0" })).toBe(false);
  });
});

describe("a write only takes the places it fits (MESITA-7363, MESITA-7408)", () => {
  const rows = [
    { key: "held", word: "Live" as const },
    { key: "missing", word: "Not on Mesita" as const },
    { key: "gone", word: "Deleted" as const },
  ];
  const take = (action: CrenupAction, done: string[] = [], max = 250) => {
    const p = planRun(action, rows, (r) => r.word, new Set(done), max);
    return { targets: p.targets.map((r) => r.key), refused: p.refused.map((r) => r.row.key) };
  };

  it("creates only what Mesita lacks, and writes only what it holds", () => {
    expect(take("create")).toEqual({ targets: ["missing"], refused: ["held", "gone"] });
    for (const action of ["delete", "enrich", "google-update", "reviews-update", "unlist"] as const) {
      expect(take(action)).toEqual({ targets: ["held"], refused: ["missing", "gone"] });
    }
    expect(take("list")).toEqual({ targets: [], refused: ["held", "missing", "gone"] });
  });

  it("never shows guests an unbuilt or closed place", () => {
    expect(refusal("list", "Building")).not.toBeNull();
    expect(refusal("list", "Closed")).not.toBeNull();
    expect(refusal("list", "Disabled")).toBeNull();
  });

  it("moves on past the places this action took, and stops at the maximum", () => {
    const many = ["a", "b", "c"].map((key) => ({ key }));
    const keys = (done: string[]) => planRun("enrich", many, () => "Live", new Set(done), 2).targets.map((r) => r.key);
    expect(keys([])).toEqual(["a", "b"]);
    expect(keys(["a", "b"])).toEqual(["c"]);
  });
});

describe("Rebuild never reports a skipped place as started (MESITA-3942)", () => {
  it("maps the EF's skipped ids to skipped, the rest to started", () => {
    expect(Object.fromEntries(enrichOutcomes(["a", "b", "c"], { ok: true, data: { skipped: ["b"] } }))).toEqual({
      a: { ok: true, data: "started" },
      b: { ok: true, data: "skipped" },
      c: { ok: true, data: "started" },
    });
  });

  it("reads every place of a chunk the EF refused as blocked (owned or enriching) as skipped (MESITA-6008)", () => {
    for (const blocked of ["owned", "enriching"] as const) {
      expect(
        Object.fromEntries(enrichOutcomes(["a", "b"], { ok: false, error: "refused", blocked })),
      ).toEqual({
        a: { ok: true, data: "skipped" },
        b: { ok: true, data: "skipped" },
      });
    }
  });

  it("fails every place of a chunk the EF refused for any other reason", () => {
    expect(Object.fromEntries(enrichOutcomes(["a", "b"], { ok: false, error: "nope" }))).toEqual({
      a: { ok: false, error: "nope" },
      b: { ok: false, error: "nope" },
    });
  });
});
