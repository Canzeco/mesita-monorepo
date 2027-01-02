import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CONNECT_COUNTRIES,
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
  // CONNECT_COUNTRIES moved with the payments.ts split (MESITA-7042).
  const payments = read("business/payments-connect.ts");

  it("the three vouchers on sale equal the server's catalog (MESITA-8105)", () => {
    const keys = {
      small: "voucher_200",
      medium: "voucher_1000",
      big: "voucher_5000",
    };
    for (const size of ["small", "medium", "big"] as const) {
      expect(VOUCHERS[size].price_cents).toBe(
        num(money, new RegExp(`${keys[size]}: \\{ price_cents: ([0-9_]+)`)),
      );
      expect(VOUCHERS[size].bonus_bps).toBe(
        num(money, new RegExp(`${size}_bonus_bps: ([0-9_]+)`)),
      );
    }
  });

  it("the countries equal the ones a Stripe account can open in", () => {
    const m = payments.match(/CONNECT_COUNTRIES = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    expect([...CONNECT_COUNTRIES]).toEqual(
      m![1].split(",").map((c) => c.trim().replace(/"/g, "")),
    );
  });
});
