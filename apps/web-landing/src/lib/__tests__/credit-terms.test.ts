import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BID_AMOUNTS_CENTS,
  BID_BONUS,
  bidMinutes,
  CONNECT_COUNTRIES,
  mxn,
  voucherCreditCents,
  voucherPlaceCents,
  VOUCHERS,
} from "@/lib/credit-terms";

// Mesita Business tells an owner what a guest pays, what the place receives
// and what it then owes in meals (MVP money rule): each number must equal the
// server's, or an owner reads one deal and is paid another.

const SHARED = join(
  __dirname,
  "../../../../../supabase/supabase/functions/_shared",
);
const read = (file: string) => readFileSync(join(SHARED, file), "utf8");
const num = (src: string, re: RegExp): number => {
  const m = src.match(re);
  if (!m) throw new Error(`${re} not found`);
  return Number(m[1].replace(/_/g, ""));
};

describe("the Business page's credit numbers", () => {
  const money = read("wallet/money.ts");
  const bids = read("wallet/bids.ts");
  // CONNECT_COUNTRIES moved with the payments.ts split (MESITA-7042).
  const payments = read("business/payments-connect.ts");

  it("the two vouchers on sale equal the server's catalog (MESITA-6667)", () => {
    const keys = {
      small: "voucher_200",
      big: "voucher_5000",
    };
    for (const size of ["small", "big"] as const) {
      expect(VOUCHERS[size].price_cents).toBe(
        num(money, new RegExp(`${keys[size]}: \\{ price_cents: ([0-9_]+)`)),
      );
      expect(VOUCHERS[size].bonus_bps).toBe(
        num(money, new RegExp(`${size}_bonus_bps: ([0-9_]+)`)),
      );
    }
    expect(mxn(voucherCreditCents("small"))).toBe("MX$220");
    expect(mxn(voucherPlaceCents("big"))).toBe("MX$1,900"); // 5% Mesita fee (MESITA-6725)
    expect(mxn(voucherCreditCents("big"), "pt-BR")).toBe("MX$2.400");
  });

  it("the bid amounts and bonus fall equal the server's", () => {
    // MESITA-6773: the amounts live per currency; the landing shows pesos.
    const amounts = read("wallet/bid-amounts.ts").match(/mxn: \[([0-9, ]+)\]/);
    expect(amounts).not.toBeNull();
    expect([...BID_AMOUNTS_CENTS]).toEqual(
      amounts![1].split(",").map((n) => Number(n.trim())),
    );
    expect(BID_BONUS.start_bps).toBe(num(bids, /start_bps: ([0-9]+),/));
    expect(BID_BONUS.floor_bps).toBe(num(bids, /floor_bps: ([0-9]+),/));
    expect(BID_BONUS.decay_bps_per_min).toBe(
      num(bids, /decay_bps_per_min: ([0-9]+),/),
    );
    expect(BID_BONUS.hold_min).toBe(num(bids, /hold_min: ([0-9]+),/));
    expect(bidMinutes()).toBe(60);
  });

  it("the countries equal the ones a Stripe account can open in", () => {
    const m = payments.match(/CONNECT_COUNTRIES = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    expect([...CONNECT_COUNTRIES]).toEqual(
      m![1].split(",").map((c) => c.trim().replace(/"/g, "")),
    );
  });
});
