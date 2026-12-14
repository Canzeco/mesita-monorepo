import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { REFERRAL_DISCOUNT_PERCENT } from "@/lib/referral-link-card";

// A referral link's card states a discount a restaurant then pays with (MVP
// money rule): when the server cannot be asked, the card's number must be the
// one the checkout takes off (PARTNER_DISCOUNT_PERCENT).
describe("a referral card's percent", () => {
  it("equals the server's discount", () => {
    const src = readFileSync(
      join(__dirname, "../../../../../supabase/supabase/functions/_shared/partners/code.ts"),
      "utf8",
    );
    const m = src.match(/export const PARTNER_DISCOUNT_PERCENT = (\d+);/);
    expect(m).not.toBeNull();
    expect(REFERRAL_DISCOUNT_PERCENT).toBe(Number(m![1]));
  });
});
