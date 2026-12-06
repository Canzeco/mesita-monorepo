import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openPrepays, readOwned, writeOwned } from "@/lib/bill-offer";

// MESITA-6057: the kept pay QR and the Prepay lock live in the tab's
// sessionStorage, which outlives a sign-out. A kept entry is read only by the
// guest who kept it: the next guest in the tab never sees the last one's QR,
// and their card pay is never locked on the last one's Prepay.

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const CODE = { url: "https://mesita.ai/q/abc", expires_at: "2099-01-01T00:00:00Z" };
const LOCK = { purchaseId: "pur_1", startedAt: 1, voucher: "voucher_200", partCents: 500 };

describe("a kept pay entry belongs to the guest who kept it", () => {
  beforeEach(() => {
    (globalThis as { window?: unknown }).window = { sessionStorage: memoryStorage() };
    openPrepays.owner(null);
  });
  afterEach(() => {
    openPrepays.owner(null);
    delete (globalThis as { window?: unknown }).window;
  });

  it("reads the guest's own kept code", () => {
    writeOwned("mesita.pay.code", "guest-a", CODE);
    expect(readOwned("mesita.pay.code", "guest-a")).toEqual(CODE);
  });

  it("ignores a kept code for another user", () => {
    writeOwned("mesita.pay.code", "guest-a", CODE);
    expect(readOwned("mesita.pay.code", "guest-b")).toBeNull();
  });

  it("keeps nothing and reads nothing without a known guest", () => {
    writeOwned("mesita.pay.code", null, CODE);
    expect((globalThis as unknown as { window: { sessionStorage: Storage } }).window.sessionStorage.length).toBe(0);
    writeOwned("mesita.pay.code", "guest-a", CODE);
    expect(readOwned("mesita.pay.code", null)).toBeNull();
  });

  it("ignores a code kept in the old shape, with no owner", () => {
    (globalThis as unknown as { window: { sessionStorage: Storage } }).window.sessionStorage.setItem("mesita.pay.code", JSON.stringify(CODE));
    expect(readOwned("mesita.pay.code", "guest-a")).toBeNull();
  });

  it("ignores another guest's Prepay lock, in memory and kept", () => {
    openPrepays.owner("guest-a");
    openPrepays.set("place-1", LOCK);
    expect(openPrepays.get("place-1")).toEqual(LOCK);
    openPrepays.owner("guest-b");
    expect(openPrepays.get("place-1")).toBeNull();
    openPrepays.owner("guest-a");
    expect(openPrepays.get("place-1")).toEqual(LOCK);
  });
});
