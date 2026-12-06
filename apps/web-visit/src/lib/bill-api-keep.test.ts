import { beforeEach, describe, expect, it, vi } from "vitest";

// MESITA-6139 (money): what the waiter's tab keeps for one bill (staff token,
// typed amounts) is never read back for another, and keeping null clears it.
// A draft restored onto the wrong bill would send a wrong amount.
const store = new Map<string, string>();
vi.stubGlobal("sessionStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { keepBillDraft, keepBillStaff, readBillDraft, readBillStaff } = await import("./bill-api");
const staffA = { place_id: "p", staff_token: "ta" };

describe("the per-bill keeps", () => {
  beforeEach(() => store.clear());

  it("a staff value kept for bill A is not returned for bill B", () => {
    keepBillStaff("A", staffA);
    expect(readBillStaff("A")).toEqual(staffA);
    expect(readBillStaff("B")).toBeNull();
  });

  it("a draft kept for bill A is not returned for bill B", () => {
    keepBillDraft("A", { bill: 12000, tip: 1800 });
    expect(readBillDraft("A")).toEqual({ bill: 12000, tip: 1800 });
    expect(readBillDraft("B")).toBeUndefined();
  });

  it("keeping null clears only that bill", () => {
    keepBillStaff("A", staffA);
    keepBillStaff("B", { place_id: "p", staff_token: "tb" });
    keepBillDraft("A", { bill: 1, tip: 2 });
    keepBillStaff("A", null);
    keepBillDraft("A", null);
    expect(readBillStaff("A")).toBeNull();
    expect(readBillDraft("A")).toBeUndefined();
    expect(readBillStaff("B")).toEqual({ place_id: "p", staff_token: "tb" });
  });
});
