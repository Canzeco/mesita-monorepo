import { assertEquals } from "jsr:@std/assert@1";
import { synthesizePayouts } from "./monitor.ts";

Deno.test("payouts analytics: MXN balance only, paid windows by arrival", () => {
  const now = 1_800_000_000;
  const a = synthesizePayouts(
    { available: [{ amount: 1000, currency: "mxn" }, { amount: 99, currency: "usd" }], pending: [{ amount: 300, currency: "mxn" }] },
    [
      { amount: 500, status: "paid", arrival_date: now - 86_400 },
      { amount: 700, status: "paid", arrival_date: now - 20 * 86_400 },
      { amount: 900, status: "paid", arrival_date: now - 60 * 86_400 },
      { amount: 200, status: "in_transit", arrival_date: now + 86_400 },
      { amount: 50, status: "failed", arrival_date: now - 86_400 },
    ],
    now,
  );
  assertEquals(a, {
    available_cents: 1000,
    pending_cents: 300,
    in_transit_cents: 200,
    paid_cents: 2100,
    payouts: 3,
    paid7d_cents: 500,
    paid30d_cents: 1200,
    failed: 1,
  });
});
