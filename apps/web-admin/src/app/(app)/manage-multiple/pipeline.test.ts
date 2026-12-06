// MVP test rule (MESITA-2600): only the money guard stays; UI pins were removed (MESITA-2601).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { WRITE_BOX_ACTIONS, type CrenupAction } from "./pipeline";
import { enrichOutcomes } from "./enrich-outcome";

// Keeps the "use server" actions.ts and its supabase-ef import out of the
// graph; the guard below never reaches them.
vi.mock("./actions", () => ({
  createPlacesFromGooglePlaceIds: vi.fn(),
  enrichPlacesAll: vi.fn(),
  searchPlacesByGoogleIds: vi.fn(),
  writePlaces: vi.fn(),
}));

import { confirmFor, confirmRun, type RunAsk } from "./WriteBox";

const here = dirname(fileURLToPath(import.meta.url));

describe("the write boxes never reach verify, partner or plan", () => {
  it("deletes only behind a confirm and never writes verify, partner or plan (MESITA-1664)", () => {
    const box = readFileSync(join(here, "WriteBox.tsx"), "utf8");
    // MESITA-1664 (decision: Pato) — "place cannot be partner from the
    // console": Active/Verified/Partnered never write from this page's
    // boxes. They wrote from web-business (claim → verify → own → Stripe
    // onboarding) until MESITA-2089 deleted it.
    // Delete runs in the box's one batch action (MESITA-3085).
    expect(box).toContain("writePlaces");
    expect(readFileSync(join(here, "actions.ts"), "utf8")).toContain(
      "deletePlace(id)",
    );
    expect(box).not.toContain("Verified");
    expect(box).not.toContain("Partnered");
    expect(box).not.toContain("setPlaceActive");
    expect(box).not.toContain("setPlaceVerified");
    expect(box).not.toContain("setPlacePlan");
    // The box never reaches Stripe; staff Premier left it with the Edit box
    // (MESITA-3159).
    expect(box).not.toContain("stripe");
    // This box never stamps enriched_at (MESITA-2730). Becoming Enriched is
    // the Deep Enrich run.
    expect(box).not.toContain("enriched_at");
  });
});

describe("Google Search is a bar, not a parameter panel", () => {
  it("authors no quality floors", () => {
    const searchTab = readFileSync(join(here, "SearchTab.tsx"), "utf8");
    expect(searchTab).not.toContain("minRating");
    expect(searchTab).not.toContain("minUserRatingCount");
  });
});

describe("paid, visibility and delete writes never run unconfirmed (MESITA-3942)", () => {
  /** An operator who answers every confirm `yes` and every prompt `typed`,
   *  and counts what they were asked. */
  function operator(yes: boolean, typed: string | null = null) {
    const ask = {
      confirm: vi.fn<RunAsk["confirm"]>(() => yes),
      prompt: vi.fn<RunAsk["prompt"]>(() => typed),
    };
    return ask;
  }

  it("asks before every paid write, whatever the count", () => {
    for (const action of ["create", "enrich", "reviews-update"] as const) {
      for (const n of [1, 10, 250]) {
        expect(confirmFor(action, n)).not.toBeNull();
        const no = operator(false);
        expect(confirmRun(action, n, no)).toBe(false);
        expect(no.confirm).toHaveBeenCalledTimes(1);
        const yes = operator(true);
        expect(confirmRun(action, n, yes)).toBe(true);
      }
    }
  });

  it("asks before Enable and Disable past 10 places, and lets 10 or fewer run", () => {
    for (const action of ["list", "unlist"] as const) {
      expect(confirmFor(action, 11)).not.toBeNull();
      expect(confirmRun(action, 11, operator(false))).toBe(false);
      expect(confirmRun(action, 11, operator(true))).toBe(true);
      const few = operator(false);
      expect(confirmFor(action, 10)).toBeNull();
      expect(confirmRun(action, 10, few)).toBe(true);
      expect(few.confirm).not.toHaveBeenCalled();
    }
  });

  it("asks before Delete, and past 10 places runs only on the typed count", () => {
    expect(confirmRun("delete", 3, operator(false))).toBe(false);
    const small = operator(true);
    expect(confirmRun("delete", 3, small)).toBe(true);
    expect(small.prompt).not.toHaveBeenCalled();

    expect(confirmRun("delete", 12, operator(false, "12"))).toBe(false);
    expect(confirmRun("delete", 12, operator(true, null))).toBe(false);
    expect(confirmRun("delete", 12, operator(true, "11"))).toBe(false);
    expect(confirmRun("delete", 12, operator(true, ""))).toBe(false);
    expect(confirmRun("delete", 12, operator(true, "12abc"))).toBe(false);
    const typed = operator(true, " 12 ");
    expect(confirmRun("delete", 12, typed)).toBe(true);
    expect(typed.prompt).toHaveBeenCalledTimes(1);
  });

  it("never runs a write the operator declined", () => {
    const writes: CrenupAction[] = ["create", "enrich", "reviews-update", "list", "unlist", "delete"];
    for (const action of writes) {
      expect(confirmRun(action, 50, operator(false, "50"))).toBe(false);
    }
  });

  it("keeps Delete out of Mesita Edit", () => {
    expect(WRITE_BOX_ACTIONS.edit).not.toContain("delete");
  });
});

describe("Deep Enrich never reports a skipped place as started (MESITA-3942)", () => {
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
