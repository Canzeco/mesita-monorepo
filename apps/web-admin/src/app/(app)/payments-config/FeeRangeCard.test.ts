// WHAT THIS TEST PREVENTS (MESITA-6005): Mesita's fee is money for every
// place. A blank field read as 0 % (Number("") is 0) or "1e1" read as 10 %
// would pass the range rule and save a fee nobody typed.

import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({ saveFeeRange: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { toBps } from "./FeeRangeCard";

describe("toBps", () => {
  it("refuses a blank field and anything that is not a plain percent", () => {
    for (const s of ["", "  ", "%", "1e1", "0x10", "-1", "2.555", ".5", "2.", "Infinity"]) expect(toBps(s), s).toBeNull();
  });

  it("reads plain percents with up to two decimals", () => {
    expect(toBps("0")).toBe(0);
    expect(toBps("2")).toBe(200);
    expect(toBps("2.5 %")).toBe(250);
    expect(toBps(" 12.34 ")).toBe(1234);
  });
});
