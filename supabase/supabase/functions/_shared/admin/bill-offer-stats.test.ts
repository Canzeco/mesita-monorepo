// MESITA-5145: the Pay Bill offer's Admin numbers. They decide the bonus
// tiers (money), so pinned.
import { assertEquals } from "jsr:@std/assert@1";
import { billOfferStats, DAY_MS } from "./bill-offer-stats.ts";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (days: number) => iso(NOW - days * DAY_MS);

Deno.test("shown and not now count distinct bills in the last 30 days; bought counts paid pay_bill purchases", () => {
  const ev = (event: string, bill: string, days: number) => ({ event, created_at: ago(days), payload: { bill_id: bill, place_id: "p", voucher: "voucher_1000" } });
  const s = billOfferStats({
    nowMs: NOW,
    events: [
      ev("pay_bill_offer_shown", "b1", 1),
      ev("pay_bill_offer_shown", "b1", 1), // a re-send of the same bill
      ev("pay_bill_offer_shown", "b2", 2),
      ev("pay_bill_offer_shown", "b3", 40), // outside the window
      ev("pay_bill_offer_dismissed", "b2", 2),
      { event: "pay_bill_offer_shown", created_at: ago(1), payload: null },
    ],
    purchases: [
      { id: "u1", consumer_id: "g", place_id: "p", amount_cents: 100000, bonus_cents: 15000, paid_at: ago(1) },
      { id: "u2", consumer_id: "g", place_id: "p", amount_cents: 100000, bonus_cents: 15000, paid_at: ago(45) },
    ],
    tabs: [],
    entries: [],
  });
  assertEquals([s.shown, s.not_now, s.bought], [2, 1, 1]);
  assertEquals([s.net_cost_bps, s.follow_through_bps, s.review], [null, null, false]);
  assertEquals(s.oldest_purchase_at, ago(45));
});

Deno.test("net cost is the bonus over the bill it paid; follow-through is spend in 30 days over the leftover", () => {
  const bought = NOW - 40 * DAY_MS;
  const bill = bought + 5 * 60_000;
  const s = billOfferStats({
    nowMs: NOW,
    events: [],
    purchases: [
      // Bought 40 days ago for a MX$500 bill: Medium, +MX$150.
      { id: "u1", consumer_id: "g", place_id: "p", amount_cents: 100000, bonus_cents: 15000, paid_at: iso(bought) },
      // Bought yesterday for a MX$800 bill (its 30 days are not over).
      { id: "u2", consumer_id: "h", place_id: "p", amount_cents: 100000, bonus_cents: 15000, paid_at: ago(1) },
    ],
    tabs: [
      { id: "t1", consumer_id: "g", place_id: "p", bill_cents: 50000, credit_cents: 50000, paid_at: iso(bill) },
      { id: "t2", consumer_id: "h", place_id: "p", bill_cents: 80000, credit_cents: 80000, paid_at: iso(NOW - DAY_MS + 60_000) },
      // A tab hours later is not the bill the purchase paid.
      { id: "t3", consumer_id: "g", place_id: "p", bill_cents: 90000, credit_cents: 90000, paid_at: iso(bought + 3 * 60 * 60_000) },
    ],
    entries: [
      { consumer_id: "g", place_id: "p", kind: "voucher", amount_cents: 100000, created_at: iso(bought) },
      { consumer_id: "g", place_id: "p", kind: "bonus", amount_cents: 15000, created_at: iso(bought) },
      { consumer_id: "g", place_id: "p", kind: "spend", amount_cents: -50000, created_at: iso(bill - 1000) },
      // Leftover MX$650; MX$260 spent in the next 30 days, MX$100 after them.
      { consumer_id: "g", place_id: "p", kind: "spend", amount_cents: -26000, created_at: iso(bill + 10 * DAY_MS) },
      { consumer_id: "g", place_id: "p", kind: "spend", amount_cents: -10000, created_at: iso(bill + 31 * DAY_MS) },
    ],
  });
  // Only the last 30 days' purchase counts for net cost: 15000 / 80000.
  assertEquals(s.net_cost_bps, 1875);
  assertEquals(s.net_cost_n, 1);
  // 26000 / 65000 = 40 %: under half, so Pato reviews.
  assertEquals(s.follow_through_bps, 4000);
  assertEquals(s.follow_through_n, 1);
  assertEquals(s.review, true);
});
