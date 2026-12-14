// MVP test rule: money (the paid Create confirm) and data loss (a thrown
// batch must not read as "nothing ran", MESITA-6001).
import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({}));

import { rowsAfterThrow, type Recheck } from "./batch-throw";
import { confirmFor } from "./WriteBox";

function place(over: Partial<Recheck> = {}): Recheck {
  return { placeId: "m1", name: "Cafe", listed: true, state: "live", enriching: false, ...over };
}

describe("Create confirms before its paid calls", () => {
  it("asks for one place and for many", () => {
    expect(confirmFor("create", 1)).toBe("Create 1 place? Each create runs the whole paid build (Google, Apify, Firecrawl, Perplexity and OpenAI).");
    expect(confirmFor("create", 250)).toContain("Create 250 places?");
  });
});

describe("a thrown batch never marks rows failed on the throw alone", () => {
  const ids = ["g1", "g2"];

  it("reads every row unknown until the re-check answers, and when it fails", () => {
    for (const recheck of [null, { ok: false as const, error: "down" }]) {
      const rows = rowsAfterThrow("create", ids, "boom", recheck);
      expect(Object.values(rows).map((r) => r.state)).toEqual(["unknown", "unknown"]);
    }
  });

  it("Create: a place now on Mesita is not failed; a missing one is safe to retry", () => {
    const rows = rowsAfterThrow("create", ids, "boom", { ok: true, found: new Map([["g1", place()]]) });
    expect(rows.g1?.state).toBe("existed");
    expect(rows.g2?.state).toBe("error");
  });

  it("Delete, Enable and Disable read what landed from the place's state", () => {
    const found = new Map([
      ["g1", place({ state: "archived", listed: false })],
      ["g2", place({ state: "live", listed: true })],
    ]);
    const del = rowsAfterThrow("delete", ids, "boom", { ok: true, found });
    expect([del.g1?.state, del.g2?.state]).toEqual(["ok", "error"]);
    const on = rowsAfterThrow("list", ids, "boom", { ok: true, found });
    expect([on.g1?.state, on.g2?.state]).toEqual(["error", "ok"]);
    const off = rowsAfterThrow("unlist", ids, "boom", { ok: true, found });
    expect([off.g1?.state, off.g2?.state]).toEqual(["ok", "error"]);
  });

  it("paid runs the re-check cannot see stay unknown, so Copy failed IDs leaves them out", () => {
    const found = new Map([["g1", place()], ["g2", place({ enriching: true })]]);
    for (const action of ["reviews-update", "google-update"] as const) {
      const rows = rowsAfterThrow(action, ids, "boom", { ok: true, found });
      expect([rows.g1?.state, rows.g2?.state]).toEqual(["unknown", "unknown"]);
    }
    const enrich = rowsAfterThrow("enrich", ids, "boom", { ok: true, found });
    expect([enrich.g1?.state, enrich.g2?.state]).toEqual(["unknown", "enriching"]);
  });
});
