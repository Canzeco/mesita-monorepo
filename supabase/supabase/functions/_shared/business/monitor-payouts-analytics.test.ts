import { assertEquals } from "jsr:@std/assert@1";
import { synthesizePayouts } from "./monitor.ts";
import { moneyLabel } from "../core/money-label.ts";

const now = 1_800_000_000;
const mxn = (cents: number) => ({ currency: "MXN", cents });
const usd = (cents: number) => ({ currency: "USD", cents });

Deno.test("payouts analytics: an MXN account reads as one MXN line per total, paid windows by arrival", () => {
  const a = synthesizePayouts(
    { available: [{ amount: 1000, currency: "mxn" }], pending: [{ amount: 300, currency: "mxn" }] },
    [
      { amount: 500, currency: "mxn", status: "paid", arrival_date: now - 86_400 },
      { amount: 700, currency: "mxn", status: "paid", arrival_date: now - 20 * 86_400 },
      { amount: 900, currency: "mxn", status: "paid", arrival_date: now - 60 * 86_400 },
      { amount: 200, currency: "mxn", status: "in_transit", arrival_date: now + 86_400 },
      { amount: 50, currency: "mxn", status: "failed", arrival_date: now - 86_400 },
    ],
    now,
  );
  assertEquals(a, {
    available: [mxn(1000)],
    pending: [mxn(300)],
    in_transit: [mxn(200)],
    paid: [mxn(2100)],
    payouts: 3,
    listed: 5,
    paid7d: [mxn(500)],
    paid30d: [mxn(1200)],
    failed: 1,
  });
});

Deno.test("payouts analytics: every balance currency answers with its own code (MESITA-5868)", () => {
  const a = synthesizePayouts(
    { available: [{ amount: 1000, currency: "mxn" }, { amount: 500, currency: "usd" }], pending: [{ amount: 300, currency: "mxn" }] },
    [],
    now,
  );
  assertEquals(a.available, [mxn(1000), usd(500)]);
  // A currency the balance holds reads 0 in it, never a missing line.
  assertEquals(a.pending, [mxn(300), usd(0)]);
  assertEquals(a.paid, [mxn(0), usd(0)]);
});

Deno.test("payouts analytics: a US account reads US$, never 0 from a dropped entry (MESITA-5868)", () => {
  const a = synthesizePayouts(
    { available: [{ amount: 4200, currency: "usd" }], pending: [{ amount: 100, currency: "usd" }] },
    [{ amount: 900, currency: "usd", status: "paid", arrival_date: now - 86_400 }],
    now,
  );
  assertEquals(a.available, [usd(4200)]);
  assertEquals(a.pending, [usd(100)]);
  assertEquals(a.paid, [usd(900)]);
  assertEquals(a.paid7d, [usd(900)]);
});

Deno.test("payouts analytics: a payout in another currency never adds into the MXN total (MESITA-5868)", () => {
  const a = synthesizePayouts(
    { available: [{ amount: 0, currency: "mxn" }] },
    [
      { amount: 1000, currency: "mxn", status: "paid", arrival_date: now - 86_400 },
      { amount: 70, currency: "usd", status: "paid", arrival_date: now - 86_400 },
      { amount: 30, currency: "usd", status: "pending", arrival_date: now + 86_400 },
      // A payout Stripe gave no currency is counted, never added to a total.
      { amount: 999, currency: null, status: "paid", arrival_date: now - 86_400 },
    ],
    now,
  );
  assertEquals(a.paid, [mxn(1000), usd(70)]);
  assertEquals(a.paid7d, [mxn(1000), usd(70)]);
  assertEquals(a.in_transit, [mxn(0), usd(30)]);
  assertEquals(a.available, [mxn(0), usd(0)]);
  assertEquals(a.payouts, 3);
});

Deno.test("payouts analytics: a yen balance reads in hundredths, like every amount Mesita shows (MESITA-5889)", () => {
  const a = synthesizePayouts(
    { available: [{ amount: 1000, currency: "jpy" }], pending: [{ amount: 0, currency: "jpy" }] },
    [{ amount: 2500, currency: "jpy", status: "paid", arrival_date: now - 86_400 }, { amount: 900, currency: "usd", status: "paid", arrival_date: now - 86_400 }],
    now,
  );
  assertEquals(a.available, [{ currency: "JPY", cents: 100_000 }, { currency: "USD", cents: 0 }]);
  assertEquals(a.paid, [{ currency: "JPY", cents: 250_000 }, { currency: "USD", cents: 900 }]);
  assertEquals(moneyLabel(a.available[0].cents, "JPY"), "¥1,000");
});
