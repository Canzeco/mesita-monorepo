import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BID_FEE_BPS,
  BILL_FEE_BPS,
  bidFeePct,
  PLATFORM_PRICE_CENTS,
  REFERRAL_EARN_PERCENT,
  referralEarnCents,
  usd,
  VOUCHER_FEE_BPS,
  voucherFeePct,
  voucherKeepPct,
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

const MONEY_FILE = join(
  __dirname,
  "../../../../../supabase/supabase/functions/_shared/wallet/money.ts",
);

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

  it("always carry the currency", () => {
    expect(usd("premier_max_cents")).toBe("US$1,000");
    expect(usd("premier_max_cents", "es-MX")).toBe("US$1,000");
    expect(usd("premier_max_cents", "pt-BR")).toBe("US$1.000");
    expect(usd("place_create_cents")).toBe("US$20");
    expect(usdMonthly("premier_pro_cents")).toBe("US$16.67");
    expect(usdMonthly("premier_pro_cents", "pt-BR")).toBe("US$16,67");
  });

  // The Business page says the fee a place pays and the share it keeps
  // (MESITA-6614): the server's fee, or an owner reads one cut and is
  // charged another.
  it("the voucher fee equals the server's", () => {
    const money = readFileSync(MONEY_FILE, "utf8");
    const m = money.match(/MESITA_FEE_BPS_VOUCHER\s*=\s*([0-9_]+)/);
    expect(m).not.toBeNull();
    expect(VOUCHER_FEE_BPS).toBe(Number(m![1].replace(/_/g, "")));
    const bill = money.match(/MESITA_FEE_BPS_BILL\s*=\s*([0-9_]+)/);
    expect(bill).not.toBeNull();
    expect(BILL_FEE_BPS).toBe(Number(bill![1].replace(/_/g, "")));
    const bid = money.match(/MESITA_FEE_BPS_BID\s*=\s*([0-9_]+)/);
    expect(bid).not.toBeNull();
    expect(BID_FEE_BPS).toBe(Number(bid![1].replace(/_/g, "")));
    expect(voucherFeePct()).toBe("5%");
    expect(voucherKeepPct()).toBe("95%");
    expect(bidFeePct()).toBe("10%");
  });
});
