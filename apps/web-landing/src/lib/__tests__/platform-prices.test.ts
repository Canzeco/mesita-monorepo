import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  MESITA_FEE_BPS,
  PLATFORM_PRICE_CENTS,
  REFERRAL_EARN_PERCENT,
  referralEarnCents,
  usd,
  usdMonthly,
} from "@/lib/platform-prices";

// The pricing page states a price a person then pays (MVP money rule): the
// landing's copy must equal the seed the server charges from
// (PLATFORM_PRICE_SEED), or a visitor reads one price and Stripe asks another.

const SEED_FILE = join(
  __dirname,
  "../../../../../supabase/supabase/functions/_shared/pricing/platform-prices.ts",
);

function seedCents(src: string, key: string): number {
  const m = src.match(
    new RegExp(`${key}:\\s*\\{\\s*default:\\s*([0-9_]+)\\s*\\}`),
  );
  if (!m) throw new Error(`${key} not found in PLATFORM_PRICE_SEED`);
  return Number(m[1].replace(/_/g, ""));
}

describe("the landing's prices", () => {
  const src = readFileSync(SEED_FILE, "utf8");
  const seed = src.slice(src.indexOf("PLATFORM_PRICE_SEED"));

  for (const key of Object.keys(
    PLATFORM_PRICE_CENTS,
  ) as (keyof typeof PLATFORM_PRICE_CENTS)[]) {
    it(`${key} equals the server's seed`, () => {
      expect(PLATFORM_PRICE_CENTS[key]).toBe(seedCents(seed, key));
    });
  }

  // The Referrals page promises an amount a person is then paid (MESITA-7113).
  it("a referral earns what the server pays", () => {
    const code = readFileSync(
      join(__dirname, "../../../../../supabase/supabase/functions/_shared/partners/code.ts"),
      "utf8",
    );
    expect(code).toContain(`PARTNER_COMMISSION_PERCENT = ${REFERRAL_EARN_PERCENT};`);
    expect(referralEarnCents("place_create_cents")).toBe(8_00);
    expect(referralEarnCents("premier_pro_cents")).toBe(80_00);
  });

  // The For Investors page states Mesita's fees (MESITA-7543).
  it("Mesita's fees equal the server's", () => {
    const money = readFileSync(
      join(__dirname, "../../../../../supabase/supabase/functions/_shared/wallet/money.ts"),
      "utf8",
    );
    expect(money).toContain(`MESITA_FEE_BPS_VOUCHER = ${MESITA_FEE_BPS.voucher};`);
    expect(money).toContain(`MESITA_FEE_BPS_BILL = ${MESITA_FEE_BPS.bill};`);
    expect(money).toContain(`MESITA_FEE_BPS_BID = ${MESITA_FEE_BPS.bid};`);
  });

  it("always carry the currency", () => {
    expect(usd("premier_max_cents")).toBe("US$1,000");
    expect(usd("premier_max_cents", "es-MX")).toBe("US$1,000");
    expect(usd("place_create_cents")).toBe("US$20");
    expect(usdMonthly("premier_pro_cents")).toBe("US$16.67");
    expect(usdMonthly("premier_pro_cents", "es-MX")).toBe("US$16.67");
  });

});
