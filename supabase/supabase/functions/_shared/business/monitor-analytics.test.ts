import { assertEquals } from "jsr:@std/assert@1";
import { synthesizeGifts, synthesizeVisits, synthesizeVouchers, totalsByCurrency } from "./monitor-analytics.ts";

const now = Date.parse("2026-12-01T12:00:00Z");

Deno.test("gifts analytics: claimed and waiting sums, distinct people, 30 days", () => {
  const a = synthesizeGifts(
    [
      { sender_id: "a", recipient_id: "x", at: "2026-11-30T10:00:00Z", status: "claimed", amount_cents: 10000, currency: "mxn" },
      { sender_id: "a", recipient_id: "x", at: "2026-10-01T10:00:00Z", status: "claimed", amount_cents: 5000, currency: "mxn" },
      { sender_id: "b", recipient_id: null, at: "2026-11-29T10:00:00Z", status: "open", amount_cents: 2000, currency: "mxn" },
      { sender_id: "c", recipient_id: null, at: "2026-11-01T10:00:00Z", status: "taken_back", amount_cents: 700, currency: "mxn" },
    ],
    now,
  );
  assertEquals(a, {
    gifts: 4,
    claimed: 2,
    waiting: 1,
    taken_back: 1,
    senders: 3,
    friends: 1,
    gifts30d: 2,
    claimed_value: [{ currency: "MXN", cents: 15000 }],
    waiting_value: [{ currency: "MXN", cents: 2000 }],
  });
});

Deno.test("gifts analytics: MXN and USD gifts give one value per currency, each with its own code (MESITA-5868)", () => {
  const a = synthesizeGifts(
    [
      { sender_id: "a", recipient_id: "x", at: "2026-11-30T10:00:00Z", status: "claimed", amount_cents: 10000, currency: "mxn" },
      { sender_id: "b", recipient_id: "y", at: "2026-11-30T11:00:00Z", status: "claimed", amount_cents: 2500, currency: "usd" },
      { sender_id: "b", recipient_id: null, at: "2026-11-30T12:00:00Z", status: "open", amount_cents: 1500, currency: "usd" },
    ],
    now,
  );
  assertEquals(a.claimed_value, [{ currency: "MXN", cents: 10000 }, { currency: "USD", cents: 2500 }]);
  assertEquals(a.waiting_value, [{ currency: "MXN", cents: 0 }, { currency: "USD", cents: 1500 }]);
});

Deno.test("gifts analytics: no gifts, no value lines", () => {
  const a = synthesizeGifts([], now);
  assertEquals(a.claimed_value, []);
  assertEquals(a.waiting_value, []);
});

Deno.test("totalsByCurrency: an amount without a currency adds to no total", () => {
  assertEquals(
    totalsByCurrency([{ currency: "MXN", cents: 5 }, { currency: null, cents: 7 }, { currency: "MXN", cents: 1 }]),
    [{ currency: "MXN", cents: 6 }],
  );
});

Deno.test("visits analytics: Paid in credit sums the credit part of paid bills only (MESITA-6549)", () => {
  const a = synthesizeVisits(
    [
      { consumer_id: "a", at: "2026-11-30T10:00:00Z", status: "paid", bill_cents: 10000, tip_cents: 1000, credit_cents: 4000 },
      { consumer_id: "b", at: "2026-11-30T11:00:00Z", status: "paid", bill_cents: 5000, tip_cents: 0, credit_cents: null },
      { consumer_id: "c", at: "2026-11-30T12:00:00Z", status: "open", bill_cents: 3000, tip_cents: 0, credit_cents: 3000 },
    ],
    now,
  );
  assertEquals(a.credit_cents, 4000);
  assertEquals(a.billed_cents, 15000);
  assertEquals(a.tips_cents, 1000);
});

Deno.test("vouchers analytics: the place gets the price less Mesita's recorded fee; no fee keeps the price (MESITA-6549)", () => {
  const a = synthesizeVouchers(
    [
      { consumer_id: "a", at: "2026-11-30T10:00:00Z", amount_cents: 100000, bonus_cents: 30000, refunded_cents: 0, application_fee_cents: 5000 },
      { consumer_id: "b", at: "2026-11-30T11:00:00Z", amount_cents: 20000, bonus_cents: 0, refunded_cents: 0, application_fee_cents: 0 },
      { consumer_id: "c", at: "2026-11-30T12:00:00Z", amount_cents: 1000, bonus_cents: 0, refunded_cents: 0, application_fee_cents: 2000 },
    ],
    now,
  );
  assertEquals(a.paid_cents, 121000);
  assertEquals(a.place_cents, 95000 + 20000 + 1000);
});
