import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readLastCard, writeLastCard } from "@/lib/guest-pay-draft";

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

describe("the last card", () => {
  beforeEach(() => {
    (globalThis as { window?: unknown }).window = { localStorage: memoryStorage() };
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("remembers the last card (a voucher's default), and drops a blank id", () => {
    expect(readLastCard("u1")).toBeNull();
    writeLastCard("u1", "pm_1");
    expect(readLastCard("u1")).toBe("pm_1");
    writeLastCard("u1", null);
    expect(readLastCard("u1")).toBe("pm_1");
    writeLastCard("u1", "");
    expect(readLastCard("u1")).toBe("pm_1");
    // the next account never inherits it
    expect(readLastCard("u2")).toBeNull();
    expect(readLastCard(null)).toBeNull();
  });
});
