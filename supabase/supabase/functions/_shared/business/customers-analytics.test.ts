import { assertEquals } from "jsr:@std/assert@1";
import { synthesizeCustomers } from "./customers-analytics.ts";

Deno.test("customers analytics: savers, visitors, returning, money", () => {
  const a = synthesizeCustomers([
    { owed_cents: 0, saved: true, visits: 0, spent_cents: 0, vouchers: 0 },
    { owed_cents: 5000, saved: false, visits: 1, spent_cents: 30000, vouchers: 1 },
    { owed_cents: -200, saved: true, visits: 3, spent_cents: 90000, vouchers: 0 },
  ]);
  assertEquals(a, {
    customers: 3,
    saved: 2,
    visited: 2,
    returning: 1,
    bought: 1,
    visits: 4,
    spent_cents: 120000,
    average_spent_cents: 60000,
    owed_cents: 4800,
  });
  assertEquals(synthesizeCustomers([]).average_spent_cents, 0);
});
