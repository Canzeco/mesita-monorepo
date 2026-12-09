// MESITA-6542 (money): the bid's numbers as the screens read them, the same
// rule as the SQL (wallet_bid_bonus_bps, wallet_bid_accept_open). The bonus
// starts at 100% and falls 2 points a minute down to 20%; it is paid in whole
// pesos, rounded down; the place nets 95% of the price. Pato's worked
// example: MX$1,000 accepted at 70.42% → credit MX$1,704, the place receives
// MX$950, the MX$704 bonus lands 3 hours later.

import { assertEquals } from "jsr:@std/assert@1";
import { bidBonusBps, bidBonusCents, bidPlaceCents, bidView, type BidRow, isBidAmount, parseBidSend } from "./bids.ts";
import { availableAtFor } from "./wallet.ts";
import { BONUS_WAIT_SEC } from "./money.ts";

const T0 = Date.parse("2026-12-09T20:00:00Z");
const NUMBERS = { created_at: new Date(T0).toISOString(), start_bps: 10000, floor_bps: 2000, decay_bps_per_min: 200 };

Deno.test("bids: the bonus falls 2 points a minute from 100% and stops at 20% after 40 minutes", () => {
  assertEquals(bidBonusBps(NUMBERS, T0), 10000);
  assertEquals(bidBonusBps(NUMBERS, T0 + 60_000), 9800);
  assertEquals(bidBonusBps(NUMBERS, T0 + 30_000), 9900);
  assertEquals(bidBonusBps(NUMBERS, T0 + 40 * 60_000), 2000);
  assertEquals(bidBonusBps(NUMBERS, T0 + 90 * 60_000), 2000);
  // Never above the start, even with a clock behind the bid's.
  assertEquals(bidBonusBps(NUMBERS, T0 - 60_000), 10000);
  // 70.42%: 2958 basis points fell, 14.79 minutes in.
  assertEquals(bidBonusBps(NUMBERS, T0 + 14.79 * 60_000), 7042);
});

Deno.test("bids: Pato's worked example, MX$1,000 at 70.42%", () => {
  const bonus = bidBonusCents(100000, 7042);
  assertEquals(bonus, 70400);
  assertEquals(100000 + bonus, 170400);
  assertEquals(bidPlaceCents(100000), 95000);
  assertEquals(bidPlaceCents(20000), 19000);
  assertEquals(bidBonusCents(20000, 2000), 4000);
  assertEquals(bidBonusCents(50000, 9999), 49900);
});

Deno.test("bids: a won bid's purchase is paid at once and its bonus lands 3 hours later", () => {
  assertEquals(availableAtFor("bid", T0, "paid"), new Date(T0).toISOString());
  assertEquals(availableAtFor("bid", T0, "bonus"), new Date(T0 + BONUS_WAIT_SEC * 1000).toISOString());
});

Deno.test("bids: only MX$200, MX$500 and MX$1,000", () => {
  assertEquals([20000, 50000, 100000].every(isBidAmount), true);
  assertEquals([0, 10000, 20001, 200, 1000, 500000].some(isBidAmount), false);
  const body = { request_id: crypto.randomUUID(), amount_cents: 50000, place_ids: [crypto.randomUUID()], card_pm_id: "pm_abcdefgh123" };
  assertEquals(parseBidSend(body).ok, true);
  assertEquals(parseBidSend({ ...body, amount_cents: 30000 }), { ok: false, field: "amount_cents", error: "A bid is MX$200, MX$500 or MX$1,000" });
  assertEquals(parseBidSend({ ...body, place_ids: [] }).ok, false);
  assertEquals(parseBidSend({ ...body, card_pm_id: "card_1" }).ok, false);
});

function bid(over: Partial<BidRow> = {}): BidRow {
  return {
    id: "b",
    consumer_id: "c",
    livemode: false,
    currency: "mxn",
    amount_cents: 100000,
    ...NUMBERS,
    expires_at: new Date(T0 + 40 * 60_000).toISOString(),
    show_profile: false,
    card_pm_id: "pm_abcdefgh123",
    status: "live",
    accepted_place_id: null,
    accepted_at: null,
    accepted_bonus_bps: null,
    bonus_cents: null,
    purchase_id: null,
    failure_code: null,
    ...over,
  };
}

Deno.test("bids: a live bid shows the falling numbers now; a won bid the numbers it was won at", () => {
  const live = bidView(bid(), T0 + 10 * 60_000);
  assertEquals([live.status, live.bonus_bps, live.bonus_cents, live.credit_cents, live.seconds_left], ["live", 8000, 80000, 180000, 1800]);
  const acceptedAt = new Date(T0 + 14.79 * 60_000).toISOString();
  const won = bid({ status: "accepted", accepted_place_id: "p1", accepted_at: acceptedAt, accepted_bonus_bps: 7042, bonus_cents: 70400 });
  const now = T0 + 20 * 60_000;
  const guest = bidView(won, now);
  assertEquals([guest.status, guest.bonus_bps, guest.credit_cents, guest.seconds_left], ["paid_bonus_pending", 7042, 170400, 0]);
  assertEquals(bidView(won, now, "p1").status, "paid_bonus_pending");
  assertEquals(bidView(won, now, "p2").status, "taken");
  assertEquals(bidView(won, Date.parse(acceptedAt) + BONUS_WAIT_SEC * 1000 + 1).status, "completed");
  // Past its time and not yet swept: Expired, nothing left.
  const late = bidView(bid(), T0 + 41 * 60_000);
  assertEquals([late.status, late.seconds_left], ["expired", 0]);
});
