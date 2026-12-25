// MESITA-6542 (money): the bid's numbers as the screens read them, the same
// rule as the SQL (wallet_bid_bonus_bps, wallet_bid_accept_open). The bonus
// starts at 100% and falls 2 points a minute down to 20%; it is paid in whole
// pesos, rounded down; the place keeps 95% of the price after Mesita's 5%
// (MESITA-6645; 10% until MESITA-7647). Pato's worked example: MX$1,000 accepted at 70.42% → credit
// MX$1,704, the place keeps MX$950, the MX$704 bonus lands 3 hours later.
//
// MESITA-7662: a bid sent today is fixed (Small MX$200 at +30%, Big MX$2,000
// at +40%, MESITA-7787; 10 minutes); it is stored start = floor with no fall, so the same
// rule reads it. The falling numbers below are how a bid sent before reads.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bidsLeftBySize, bidSizeCreditCents, bidSizes, parseBidListBody, placeBidSplit, placeBidStats, type PlaceBidStatRow } from "./bids.ts";
import { bidBonusBps, bidBonusCents, bidPlaceCents, bidTimeline, bidView, guestPlaceAnswer, type BidRow } from "./bid-view.ts";
import { changeBidCard, parseBidSend, sendBid } from "./bid-guest.ts";
import { acceptBid, acceptRefusal } from "./bid-accept.ts";
import { availableAtFor } from "./wallet.ts";
import { BID_AMOUNTS_BY_CURRENCY, BID_AMOUNTS_EVER, bidSizeOf, bidsLeft, isBidAmountIn } from "./bid-amounts.ts";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { BID_BONUS_WAIT_SEC } from "./money.ts";
import { FEE_AT_CHARGE } from "./fee.ts";
import { checkCard } from "./card-check.ts";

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

Deno.test("bids: a won bid's purchase is paid at once and its bonus lands 3 hours later, as a voucher's (MESITA-7662)", () => {
  assertEquals(BID_BONUS_WAIT_SEC, 3 * 3600);
  assertEquals(availableAtFor("bid", T0, "paid"), new Date(T0).toISOString());
  assertEquals(availableAtFor("bid", T0, "bonus"), new Date(T0 + 3 * 3600_000).toISOString());
  assertEquals(availableAtFor("voucher_200", T0, "bonus"), new Date(T0 + 3 * 3600_000).toISOString());
});

Deno.test("bids: two sizes only, MX$200 and MX$2,000 in pesos, US$10 and US$100 in dollars (MESITA-7662)", () => {
  assertEquals([20000, 200000].every((c) => isBidAmountIn(c, "mxn")), true);
  assertEquals([0, 10000, 20001, 200, 1000, 500000, 2000, 50000, 100000].some((c) => isBidAmountIn(c, "mxn")), false);
  assertEquals([1000, 10000].every((c) => isBidAmountIn(c, "usd")), true);
  assertEquals([100000, 2000, 5000, 20000, 50000, 2500, 0].some((c) => isBidAmountIn(c, "USD")), false);
  assertEquals([1000, 20000].some((c) => isBidAmountIn(c, "cad")), false, "bids are off in any other currency");
  assertEquals([bidSizeOf(20000, "mxn"), bidSizeOf(200000, "mxn"), bidSizeOf(1000, "usd"), bidSizeOf(10000, "USD")], ["small", "big", "small", "big"]);
  assertEquals([bidSizeOf(100000, "mxn"), bidSizeOf(20000, "usd"), bidSizeOf(20000, "cad")], [null, null, null], "an amount of the falling model has no size");
  const body = { request_id: crypto.randomUUID(), amount_cents: 200000, place_ids: [crypto.randomUUID()], card_pm_id: "pm_abcdefgh123" };
  const ok = parseBidSend(body);
  assertEquals(ok.ok && ok.currency, "mxn", "a phone that names no currency bids in pesos");
  assertEquals(parseBidSend({ ...body, amount_cents: 50000 }), { ok: false, field: "amount_cents", error: "A bid is MX$200 or MX$2,000" });
  assertEquals(parseBidSend({ ...body, amount_cents: 2000 }).ok, false, "MX$20 is not a peso amount");
  const us = parseBidSend({ ...body, amount_cents: 1000, currency: "USD" });
  assertEquals(us.ok && [us.amountCents, us.currency], [1000, "usd"]);
  assertEquals(parseBidSend({ ...body, amount_cents: 100000, currency: "usd" }), { ok: false, field: "amount_cents", error: "A bid is US$10 or US$100" });
  assertEquals(parseBidSend({ ...body, amount_cents: 2000, currency: "cad" }), { ok: false, field: "currency", error: "Bids are in MXN or USD" });
  assertEquals(parseBidSend({ ...body, place_ids: [] }).ok, false);
  assertEquals(parseBidSend({ ...body, card_pm_id: "card_1" }).ok, false);
});

// MESITA-7662 (money): what a place owes for a bid, and how many its room holds.
Deno.test("bids: Small is +30% and Big +40%, fixed; a place's bids left are its room over the full credit", () => {
  const cfg = { small_bonus_bps: 3000, big_bonus_bps: 4000 };
  assertEquals(bidSizes(BID_AMOUNTS_BY_CURRENCY.mxn, cfg), [
    { key: "small", amount_cents: 20000, bonus_bps: 3000 },
    { key: "big", amount_cents: 200000, bonus_bps: 4000 },
  ]);
  // MX$200 pays MX$260 of credit; MX$2,000 pays MX$2,800. The place keeps 95%.
  assertEquals([bidSizeCreditCents(20000, 3000), bidSizeCreditCents(200000, 4000)], [26000, 280000]);
  assertEquals([bidPlaceCents(20000), bidPlaceCents(200000)], [19000, 190000]);
  // A fixed bid reads the same bonus at every moment.
  const fixed = { created_at: new Date(T0).toISOString(), start_bps: 4000, floor_bps: 4000, decay_bps_per_min: 0 };
  assertEquals([bidBonusBps(fixed, T0), bidBonusBps(fixed, T0 + 9 * 60_000), bidBonusBps(fixed, T0 + 3600_000)], [4000, 4000, 4000]);
  // Room MX$1,000: three Small bids, no Big one.
  assertEquals(bidsLeftBySize(100000, "mxn", cfg), { small: 3, big: 0 });
  assertEquals(bidsLeftBySize(1000000, "mxn", cfg), { small: 38, big: 3 });
  assertEquals(bidsLeftBySize(279999, "mxn", cfg), { small: 10, big: 0 }, "one cent short of a Big bid's credit is none left");
  assertEquals(bidsLeftBySize(14000, "usd", cfg), { small: 10, big: 1 });
  assertEquals(bidsLeftBySize(1000000, "cad", cfg), { small: 0, big: 0 }, "no bids where bids are off");
  assertEquals([bidsLeft(0, 30000), bidsLeft(-5, 30000), bidsLeft(100000, 0)], [0, 0, 0]);
});

Deno.test("bids: each place's answer as the guest reads it (MESITA-7662)", () => {
  const link = (answer: "not_now" | "card_declined" | "accepted" | null) => ({ place_id: "p", answer, answered_at: answer ? new Date(T0).toISOString() : null });
  assertEquals(guestPlaceAnswer(link(null), "live"), "waiting");
  assertEquals(guestPlaceAnswer(link(null), "expired"), "no_answer");
  assertEquals(guestPlaceAnswer(link(null), "accepted"), "no_answer");
  assertEquals(guestPlaceAnswer(link("not_now"), "live"), "not_now");
  assertEquals(guestPlaceAnswer(link("card_declined"), "live"), "card_declined");
  assertEquals(guestPlaceAnswer(link("accepted"), "accepted"), "accepted");
});

Deno.test("bids: a place that already answered is told so at Accept (MESITA-7662)", async () => {
  const passed = acceptRefusal("passed");
  assertEquals(passed.status, 409);
  assertEquals(await passed.json(), { ok: false, code: "passed", error: "You passed on this bid." });
  const declined = acceptRefusal("card_declined");
  assertEquals(declined.status, 409);
  assertEquals((await declined.json()).error, "The guest's card was declined. Nothing was charged, and this bid is closed for your place.");
});

Deno.test("bids: the bonus is whole dollars in dollars, rounded down, as whole pesos in pesos (MESITA-6773)", () => {
  // US$50 at 41% is US$20.50: paid US$20.
  assertEquals(bidBonusCents(5000, 4100), 2000);
  assertEquals(bidBonusCents(2000, 5000), 1000);
  assertEquals(bidBonusCents(2000, 2000), 400);
  // US$500 at 35.21% is US$176.05: paid US$176.
  assertEquals(bidBonusCents(50000, 3521), 17600);
  // US$20 at 47.99% is US$9.598: paid US$9.
  assertEquals(bidBonusCents(2000, 4799), 900);
});

Deno.test("bids: one table, copied byte for byte from packages/place-profile and equal to the SQL's (MESITA-6773)", async () => {
  const here = await Deno.readTextFile(new URL("./bid-amounts.ts", import.meta.url));
  const source = await Deno.readTextFile(new URL("../../../../../packages/place-profile/src/lib/bid-amounts.ts", import.meta.url));
  assertEquals(here, source, "edit packages/place-profile/src/lib/bid-amounts.ts, then run `deno task sync-shared`");
  assertEquals({ mxn: [...BID_AMOUNTS_BY_CURRENCY.mxn], usd: [...BID_AMOUNTS_BY_CURRENCY.usd] }, { mxn: [20000, 200000], usd: [1000, 10000] });
  // The newest migration that writes wallet_bid_amounts holds the same lists.
  const dir = new URL("../../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const e of Deno.readDir(dir)) if (e.name.endsWith(".sql")) files.push(e.name);
  let sql = "";
  for (const f of files.sort()) {
    const text = await Deno.readTextFile(new URL(f, dir));
    if (text.includes("function public.wallet_bid_amounts(")) sql = text;
  }
  for (const [currency, list] of Object.entries(BID_AMOUNTS_BY_CURRENCY)) {
    assertEquals(sql.includes(`when '${currency}' then array[${list.join(", ")}]`), true, `wallet_bid_amounts('${currency}') differs`);
  }
  // The table's CHECK keeps every amount ever sold, so a bid of the falling
  // model still reads (MESITA-7662).
  for (const [currency, list] of Object.entries(BID_AMOUNTS_EVER)) {
    assertEquals(sql.includes(`currency = '${currency}' and amount_cents = any (array[${list.join(", ")}])`), true, `the ${currency} CHECK differs`);
    assertEquals((BID_AMOUNTS_BY_CURRENCY as Record<string, readonly number[]>)[currency].every((c) => (list as readonly number[]).includes(c)), true);
  }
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
    ended_at: null,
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
  assertEquals(bidView(won, Date.parse(acceptedAt) + BID_BONUS_WAIT_SEC * 1000 + 1).status, "completed");
  // Past its time and not yet swept: Expired, nothing left.
  const late = bidView(bid(), T0 + 41 * 60_000);
  assertEquals([late.status, late.seconds_left], ["expired", 0]);
});

// MESITA-6766 (money): a won bid's purchase decides Refunded and Disputed,
// for the guest and the winning place, by the voucher's rule.
Deno.test("bids: a refunded, partly refunded, disputed or paid-then-needs_review bid reads Refunded / Disputed on both tickets", () => {
  const acceptedAt = new Date(T0 + 5 * 60_000).toISOString();
  const later = Date.parse(acceptedAt) + BID_BONUS_WAIT_SEC * 1000 + 1;
  const won = (purchase: BidRow["wallet_purchases"]) =>
    bid({ status: "accepted", accepted_place_id: "p1", accepted_at: acceptedAt, accepted_bonus_bps: 9000, bonus_cents: 90000, purchase_id: "pu", wallet_purchases: purchase });
  const paid = { status: "paid", dispute_status: null, paid_at: acceptedAt };
  const cases: Array<[BidRow["wallet_purchases"], string]> = [
    [paid, "completed"],
    [null, "completed"], // a read that carries no purchase keeps today's word
    [{ ...paid, status: "refunded" }, "refunded"],
    [{ ...paid, status: "partly_refunded" }, "refunded"],
    [{ ...paid, status: "needs_review" }, "refunded"], // paid, then a refund the credit could not cover
    [{ ...paid, dispute_status: "needs_response" }, "disputed"],
    [{ ...paid, dispute_status: "lost" }, "disputed"],
    [{ ...paid, dispute_status: "won" }, "completed"],
    [{ ...paid, status: "partly_refunded", dispute_status: "under_review" }, "disputed"],
    [{ ...paid, status: "refunded", dispute_status: "under_review" }, "refunded"],
  ];
  for (const [purchase, want] of cases) {
    const b = won(purchase);
    assertEquals(bidView(b, later).status, want, `guest ${JSON.stringify(purchase)}`);
    assertEquals(bidView(b, later, "p1").status, want, `place ${JSON.stringify(purchase)}`);
    assertEquals(bidView(b, later, "p2").status, "taken");
  }
  // Refunded before the bonus landed: still Refunded, and no bonus step is promised.
  const early = won({ ...paid, status: "refunded" });
  const view = bidView(early, Date.parse(acceptedAt) + 60_000, "p1");
  assertEquals([view.status, view.bonus_available_at], ["refunded", null]);
  assertEquals(bidTimeline(early, view).map((s) => s.key), ["sent", "accepted"]);
});

// MESITA-6544: Monitor › Bids' four numbers are money an owner reads.
Deno.test("bids: the place's numbers — 95% received (Mesita's 5%, MESITA-7647), credit = price + bonus, only this place's unrefunded wins", () => {
  const future = new Date(T0 + 10 * 60_000).toISOString();
  const past = new Date(T0 - 10 * 60_000).toISOString();
  const row = (over: Partial<PlaceBidStatRow>): PlaceBidStatRow => ({
    status: "accepted", expires_at: past, accepted_place_id: "p1", amount_cents: 100000, bonus_cents: 70400, purchase_status: "paid", ...over,
  });
  const stats = placeBidStats([
    row({}), // MX$1,000 at 70.42%: receives MX$950, gives MX$1,704
    row({ amount_cents: 20000, bonus_cents: 4000 }), // MX$200 at 20%: receives MX$190, gives MX$240
    row({ accepted_place_id: "p2" }), // another place won it
    row({ purchase_status: "refunded" }),
    row({ purchase_status: "partly_refunded" }),
    row({ status: "live", expires_at: future, accepted_place_id: null, bonus_cents: null, purchase_status: null }),
    row({ status: "live", expires_at: past, accepted_place_id: null, bonus_cents: null, purchase_status: null }), // past its time
    row({ status: "expired", accepted_place_id: null, bonus_cents: null, purchase_status: null }),
  ], "p1", T0, true);
  assertEquals(stats, { live: 1, sent: 8, ended: 6, accepted: 2, received_cents: 95000 + 19000, credit_cents: 170400 + 24000, bonus_cents: 74400 });
  assertEquals(placeBidStats([], "p1", T0), { live: 0, sent: 0, ended: 0, accepted: 0, received_cents: 0, credit_cents: 0, bonus_cents: 0 });
});

// MESITA-7595 (money): the place's pages say what it really gets. Off (today),
// no fee is shown and the whole price is the place's; on, 5% and 95%. A won
// bid reads its own charge, whatever the switch says now: one opened at the
// old 10% keeps it (MESITA-7647).
Deno.test("bids: the place's share follows collect_fee — fee on 5%/95%, fee off 0/100%, a won bid reads its charge", () => {
  assertEquals(placeBidSplit(100000, true), { fee_cents: 5000, place_cents: 95000 });
  assertEquals(placeBidSplit(20000, true), { fee_cents: 1000, place_cents: 19000 });
  assertEquals(placeBidSplit(100000, false), { fee_cents: 0, place_cents: 100000 });
  assertEquals(placeBidSplit(20000, false), { fee_cents: 0, place_cents: 20000 });
  // Won with the fee carried: the stored fee, even with the switch off now.
  // This row was opened at the old 10% and still reads 10%.
  const carried = { application_fee_cents: 10000, fee_collected: FEE_AT_CHARGE };
  assertEquals(placeBidSplit(100000, false, carried), { fee_cents: 10000, place_cents: 90000 });
  // Won without it (the row's default 'invoice'): no fee, even with the switch on now.
  const none = { application_fee_cents: 10000, fee_collected: "invoice" };
  assertEquals(placeBidSplit(100000, true, none), { fee_cents: 0, place_cents: 100000 });
  // A stored fee never exceeds the price.
  assertEquals(placeBidSplit(1000, true, { application_fee_cents: 5000, fee_collected: FEE_AT_CHARGE }), { fee_cents: 1000, place_cents: 0 });

  // The four numbers: You received follows the same rule.
  const past = new Date(T0 - 10 * 60_000).toISOString();
  const won = (over: Partial<PlaceBidStatRow>): PlaceBidStatRow => ({
    status: "accepted", expires_at: past, accepted_place_id: "p1", amount_cents: 100000, bonus_cents: 70400, purchase_status: "paid", ...over,
  });
  assertEquals(placeBidStats([won({})], "p1", T0, false).received_cents, 100000);
  assertEquals(placeBidStats([won({})], "p1", T0).received_cents, 100000);
  assertEquals(placeBidStats([won({})], "p1", T0, true).received_cents, 95000);
  assertEquals(placeBidStats([won({ purchase_fee: none })], "p1", T0, true).received_cents, 100000);
  assertEquals(placeBidStats([won({ purchase_fee: carried })], "p1", T0, false).received_cents, 90000);
});

Deno.test("bids: business-bid-list's history cursor is checked", () => {
  assertEquals(parseBidListBody({}), { ok: true, scope: "full", before: null, period: "all" });
  assertEquals(parseBidListBody({ scope: "live" }), { ok: true, scope: "live", before: null, period: "all" });
  // MESITA-6754: the page's period, else all time; anything else is refused.
  assertEquals(parseBidListBody({ period: "week" }), { ok: true, scope: "full", before: null, period: "week" });
  assertEquals(parseBidListBody({ period: "year" }).ok, false);
  assertEquals(parseBidListBody({ scope: "all" }).ok, false);
  const id = "11111111-1111-4111-8111-111111111111";
  assertEquals(parseBidListBody({ before: { created_at: "2026-12-09T20:00:00.123456+00:00", id } }).ok, true);
  assertEquals(parseBidListBody({ before: { created_at: "yesterday", id } }).ok, false);
  assertEquals(parseBidListBody({ before: { created_at: "2026-12-09T20:00:00Z),id.gt.(x", id } }).ok, false);
  assertEquals(parseBidListBody({ before: { created_at: "2026-12-09T20:00:00Z", id: "x" } }).ok, false);
  assertEquals(parseBidListBody({ before: "2026-12-09" }).ok, false);
});

// MESITA-6588 (money): Accept charges the guest's card for credit, so the
// money kill switch stops it before any bid, place or Stripe read, as it
// stops a Send.
Deno.test("bids: Accept refuses while buying is paused, before reading anything else", async () => {
  const touched: string[] = [];
  const admin = {
    from(table: string) {
      touched.push(table);
      if (table !== "app_config") throw new Error(`unexpected read: ${table}`);
      const row = { feature_flags: { bids: true }, money_config: { buying_paused: true } };
      const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: row, error: null }) };
      return q;
    },
    rpc() {
      throw new Error("unexpected rpc");
    },
  } as unknown as SupabaseClient;
  const res = await acceptBid(admin, "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", { stripe: null });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "paused");
  assertEquals(touched.every((t) => t === "app_config"), true);
});

Deno.test("bids: a closed or voucher-off place reads why it cannot accept (place_off)", async () => {
  const res = acceptRefusal("place_off");
  assertEquals(res.status, 409);
  assertEquals(await res.json(), { ok: false, code: "place_off", error: "This place can't accept bids right now." });
});

// MESITA-6590 (money): Accept checks the guest's saved card on a first
// charge only. A replay whose purchase row already names a PaymentIntent
// reads that charge on Stripe: the guest removed the card after it was
// charged, and the bid still closes accepted, not failed.
const PLACE = "11111111-1111-4111-8111-111111111111";
const BID_ID = "22222222-2222-4222-8222-222222222222";
const PURCHASE_ID = "33333333-3333-4333-8333-333333333333";

function acceptWorld(purchase: Partial<PurchaseCardRow>, stripeOver?: (method: string, path: string) => Record<string, unknown> | undefined) {
  const releases: string[] = [];
  const closes: Array<{ outcome: string; code: string | null }> = [];
  const released: string[] = [];
  const stripeCalls: string[] = [];
  const bid = {
    id: BID_ID,
    consumer_id: "c",
    livemode: false,
    currency: "mxn",
    amount_cents: 100000,
    start_bps: 10000,
    floor_bps: 2000,
    decay_bps_per_min: 200,
    expires_at: new Date(T0 + 3600_000).toISOString(),
    show_profile: false,
    card_pm_id: "pm_removed",
    status: "accepting",
    accepted_place_id: PLACE,
    accepted_at: new Date(T0).toISOString(),
    accepted_bonus_bps: 7042,
    bonus_cents: 70400,
    purchase_id: PURCHASE_ID,
    failure_code: null,
    ended_at: null,
    created_at: new Date(T0 - 60_000).toISOString(),
  };
  const tables: Record<string, unknown> = {
    app_config: { feature_flags: { bids: true }, money_config: { buying_paused: false } },
    wallet_bids: bid,
    place_payment_accounts: { place_id: PLACE, stripe_account_id: "acct_place", livemode: false, charges_enabled: true },
    consumer_stripe_customers: { stripe_customer: "cus_guest" },
  };
  const admin = {
    from(table: string) {
      const result = { data: tables[table] ?? null, error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "or", "order", "limit", "range", "neq", "not"]) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(result);
      q.single = () => Promise.resolve(result);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return q;
    },
    rpc(name: string, params: Record<string, unknown>) {
      if (name === "places_awaiting_signature") return Promise.resolve({ data: [], error: null });
      if (name === "wallet_bid_accept_open") {
        return Promise.resolve({
          data: { ok: true, status: "accepting", purchase_id: PURCHASE_ID, consumer_id: "c", card_pm_id: "pm_removed", currency: "mxn" },
          error: null,
        });
      }
      if (name === "wallet_bid_accept_close") {
        // The SQL's guard (MESITA-6591): only while the bid names the
        // press's purchase.
        if (params.p_purchase_id != null && params.p_purchase_id !== bid.purchase_id) {
          return Promise.resolve({ data: { ok: false, code: "not_accepting", status: bid.status }, error: null });
        }
        closes.push({ outcome: String(params.p_outcome), code: (params.p_code as string | null) ?? null });
        // MESITA-7662: a refused card ends that place's Accept only; with
        // another place still to answer, the bid goes back to live.
        bid.status = params.p_outcome === "failed" ? "live" : params.p_outcome as string;
        return Promise.resolve({ data: { ok: true, status: bid.status }, error: null });
      }
      if (name === "wallet_bid_accept_release") {
        // The SQL's rule: only the accepting place, only a row failed and
        // released place-side (stripe_error bid_place:*).
        releases.push(String(params.p_place_id));
        if (bid.status !== "accepting" || bid.accepted_place_id !== params.p_place_id) {
          return Promise.resolve({ data: { ok: false, code: "not_accepting", status: bid.status }, error: null });
        }
        const ok = bid.status === "accepting" && params.p_place_id === PLACE && row.status === "failed" &&
          (released.at(-1) ?? "").startsWith("bid_place:");
        if (ok) bid.status = "live";
        return Promise.resolve({ data: ok ? { ok: true, status: "live" } : { ok: false, code: "purchase_open" }, error: null });
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  } as unknown as SupabaseClient;
  let row: PurchaseCardRow = {
    id: PURCHASE_ID,
    status: "opening",
    consumer_id: "c",
    place_id: PLACE,
    voucher: "bid",
    amount_cents: 100000,
    bonus_cents: 70400,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: null,
    created_at: new Date(T0).toISOString(),
    ...purchase,
  };
  const store: PurchaseStore = {
    read: () => Promise.resolve({ ...row }),
    followers: () => Promise.resolve([]),
    openPi: () => Promise.resolve(false),
    release: (_id, code, opts) => {
      released.push(code);
      if (opts?.onlyUncharged && row.stripe_payment_intent_id) return Promise.resolve();
      if (row.status === "opening" || row.status === "open") row = { ...row, status: "failed" };
      return Promise.resolve();
    },
    credit: (_id, pi) => {
      row = { ...row, status: "paid", stripe_payment_intent_id: pi };
      return Promise.resolve("credited");
    },
  };
  // The guest removed the saved card: Stripe no longer finds it on them.
  const stripe: StripeCall = (method, path) => {
    stripeCalls.push(`${method} ${path}`);
    if (stripeOver) {
      try {
        const answer = stripeOver(method, path);
        if (answer) return Promise.resolve(answer);
      } catch (err) {
        return Promise.reject(err);
      }
    }
    if (path === "payment_methods/pm_removed") {
      return Promise.reject(new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such PaymentMethod"));
    }
    if (method === "GET" && path === "payment_intents/pi_paid") return Promise.resolve({ id: "pi_paid", status: "succeeded" });
    return Promise.reject(new Error(`unexpected stripe ${method} ${path}`));
  };
  return { admin, store, stripe, closes, released, releases, stripeCalls, bid, row: () => row };
}

Deno.test("bids: an Accept replay after the guest removed the card reads the succeeded charge and ends accepted", async () => {
  const w = acceptWorld({ status: "open", stripe_payment_intent_id: "pi_paid" });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).status, "accepted");
  assertEquals(w.closes, [{ outcome: "accepted", code: null }]);
  assertEquals(w.released, []);
  assertEquals(w.stripeCalls, ["GET payment_intents/pi_paid"]);
  assertEquals(w.row().status, "paid");
});

Deno.test("bids: a first Accept with the card removed still closes the bid as card_missing, with no charge", async () => {
  const w = acceptWorld({});
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "card_declined");
  assertEquals(w.closes, [{ outcome: "failed", code: "card_missing" }]);
  assertEquals(w.released, ["bid_card_missing"]);
  assertEquals(w.stripeCalls, ["GET payment_methods/pm_removed"]);
  assertEquals(w.row().status, "failed");
});

// MESITA-6591 (money): a refusal from the place's own Stripe account (not a
// card error) releases the row and leaves the bid live for every place; the
// place reads about its own Stripe, never "The guest's card was declined". A
// real decline still fails the bid.
const OWN_CARD = (method: string, path: string): Record<string, unknown> | undefined => {
  if (method === "GET" && path === "payment_methods/pm_removed") return { id: "pm_removed", customer: "cus_guest", type: "card" };
  if (path === "payment_methods") return { id: "pm_cloned" };
  return undefined;
};

Deno.test("bids: the place's own Stripe refusing the charge leaves the bid live and tells the place about its Stripe", async () => {
  const w = acceptWorld({}, (method, path) => {
    const own = OWN_CARD(method, path);
    if (own) return own;
    if (path === "payment_intents") throw new StripeError(path, "invalid_request_error", "account_invalid", 400, "restricted");
  });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  const body = await res.json();
  assertEquals(body.code, "needs_stripe");
  assertEquals(body.error, "Finish connecting Stripe before accepting bids.");
  assertEquals(w.closes, []);
  assertEquals(w.released, ["bid_place:account_invalid"]);
  assertEquals(w.releases, [PLACE]);
  assertEquals(w.bid.status, "live");
  assertEquals(w.row().status, "failed");
});

Deno.test("bids: Mesita's own abort before confirming leaves the bid live and asks the place to try again", async () => {
  const w = acceptWorld({}, (method, path) => {
    const own = OWN_CARD(method, path);
    if (own) return own;
    if (path === "payment_intents") return { id: "pi_new", status: "requires_confirmation" };
    if (path === "payment_intents/pi_new/cancel") return { id: "pi_new", status: "canceled" };
  });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "try_again");
  assertEquals(w.closes, []);
  assertEquals(w.released, ["bid_place:pi_write"]);
  assertEquals(w.bid.status, "live");
});

Deno.test("bids: a real card decline ends that place's Accept only; the bid stays open for the others (MESITA-7662)", async () => {
  const w = acceptWorld({}, (method, path) => {
    const own = OWN_CARD(method, path);
    if (own) return own;
    if (path === "payment_intents") throw new StripeError(path, "card_error", "card_declined", 402, "declined");
  });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  const body = await res.json();
  assertEquals(body.code, "card_declined");
  assertEquals(body.error, "The guest's card was declined. Nothing was charged, and this bid is closed for your place.");
  assertEquals(w.closes, [{ outcome: "failed", code: "card_declined" }]);
  assertEquals(w.releases, []);
  assertEquals(w.bid.status, "live");
});

// MESITA-6591 (money): a stale twin press never fails a bid another place
// holds. Press A released the row place-side and the bid went back to live;
// place 2 accepted it on a new purchase. Press B, replaying the released
// row, reads purchase_failed: the release answers not_accepting, nothing is
// closed, and place 1 reads that the bid is taken.
Deno.test("bids: a stale press on a released row never fails the bid another place now holds", async () => {
  const w = acceptWorld({ status: "failed" });
  w.released.push("bid_place:account_invalid");
  Object.assign(w.bid, { accepted_place_id: "44444444-4444-4444-8444-444444444444", purchase_id: "55555555-5555-4555-8555-555555555555" });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "taken");
  assertEquals(w.closes, []);
  assertEquals(w.bid.status, "accepting");
  assertEquals(w.stripeCalls, []);
});

Deno.test("bids: a stale press after the cron put the bid back to live reads the place-side line, not a decline", async () => {
  const w = acceptWorld({ status: "failed" });
  w.released.push("bid_place:account_invalid");
  Object.assign(w.bid, { status: "live", accepted_place_id: null, purchase_id: null });
  const res = await acceptBid(w.admin, PLACE, BID_ID, { stripe: w.stripe, livemode: false, nowMs: T0, store: w.store });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "try_again");
  assertEquals(w.closes, []);
  assertEquals(w.bid.status, "live");
});

// MESITA-6760 (money): Send checks the card with its bank for MX$0, and no
// bid opens on a card that bank refuses or still wants the guest to confirm.
const REQUEST = "66666666-6666-4666-8666-666666666666";

function sendWorld(si: (method: string) => Record<string, unknown>, over: { places?: Array<{ id: string; currency: string }>; amountCents?: number; currency?: string } = {}) {
  const opened: string[] = [];
  const rpcParams: Array<Record<string, unknown>> = [];
  const calls: Array<{ call: string; params?: Record<string, unknown>; key?: string }> = [];
  const tables: Record<string, unknown> = {
    app_config: { feature_flags: { bids: true }, money_config: { buying_paused: false } },
    consumer_stripe_customers: { stripe_customer: "cus_guest" },
    place_payment_accounts: [{ place_id: PLACE, livemode: false, charges_enabled: true }],
    wallet_bids: { ...bid({ id: BID_ID, created_at: new Date(T0).toISOString() }) },
    places: over.places ?? [{ id: PLACE, currency: "MXN" }],
  };
  const admin = {
    from(table: string) {
      const result = { data: tables[table] ?? null, error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "limit"]) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(result);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return q;
    },
    rpc(name: string, params: Record<string, unknown>) {
      if (name === "places_awaiting_signature") return Promise.resolve({ data: [], error: null });
      opened.push(name);
      rpcParams.push(params);
      return Promise.resolve({ data: { ok: true, bid_id: BID_ID }, error: null });
    },
  } as unknown as SupabaseClient;
  const stripe: StripeCall = (method, path, params, opts) => {
    calls.push({ call: `${method} ${path}`, params, key: opts?.idempotencyKey });
    if (path.startsWith("payment_methods/")) return Promise.resolve({ id: "pm_abcdefgh123", customer: "cus_guest", type: "card" });
    try {
      return Promise.resolve(si(method));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  const send = () =>
    sendBid(admin, "c", { requestId: REQUEST, amountCents: over.amountCents ?? 100000, currency: over.currency, placeIds: [PLACE], cardPmId: "pm_abcdefgh123", showProfile: false }, {
      stripe,
      livemode: false,
      nowMs: T0,
      publishableKey: "pk_test_x",
    });
  return { opened, rpcParams, calls, send };
}

Deno.test("bids: a pick in pesos and dollars is refused before any bank is asked (MESITA-6773)", async () => {
  const w = sendWorld(() => ({ id: "seti_1", status: "succeeded" }), { places: [{ id: PLACE, currency: "MXN" }, { id: "p2", currency: "USD" }] });
  const res = await w.send();
  const body = await res.json();
  assertEquals([res.status, body.code, body.error], [409, "mixed_currency", "A bid is in one currency. Pick places that all take the same one."]);
  assertEquals(w.opened, []);
  assertEquals(w.calls.filter((c) => c.call === "POST setup_intents"), []);
});

Deno.test("bids: an amount picked in pesos for dollar places is refused, naming their currency (MESITA-6773)", async () => {
  const w = sendWorld(() => ({ id: "seti_1", status: "succeeded" }), { places: [{ id: PLACE, currency: "USD" }, { id: "p2", currency: "usd" }], amountCents: 20000 });
  const res = await w.send();
  assertEquals([res.status, (await res.json()).currency], [409, "usd"]);
  assertEquals(w.opened, []);
});

Deno.test("bids: a US$ bid opens in dollars (MESITA-6773)", async () => {
  const w = sendWorld(() => ({ id: "seti_1", status: "succeeded" }), { places: [{ id: PLACE, currency: "USD" }, { id: "p2", currency: "USD" }], amountCents: 5000, currency: "usd" });
  assertEquals((await w.send()).status, 200);
  assertEquals(w.opened, ["wallet_bid_open"]);
  assertEquals([w.rpcParams[0].p_amount_cents, w.rpcParams[0].p_currency], [5000, "usd"]);
});

Deno.test("bids: Send checks the card for MX$0 and then opens the bid", async () => {
  const w = sendWorld(() => ({ id: "seti_1", status: "succeeded" }));
  assertEquals((await w.send()).status, 200);
  assertEquals(w.opened, ["wallet_bid_open"]);
  assertEquals(w.calls.map((c) => c.call), ["GET payment_methods/pm_abcdefgh123", "POST setup_intents"]);
  // A SetupIntent has no amount: nothing is charged or held.
  assertEquals([w.calls[1].params?.confirm, w.calls[1].params?.usage, "amount" in (w.calls[1].params ?? {})], [true, "off_session", false]);
  assertEquals(w.calls[1].key, `bid-card-check:${REQUEST}:pm_abcdefgh123`);
});

Deno.test("bids: a card its bank refuses sends no bid", async () => {
  const w = sendWorld(() => {
    throw new StripeError("setup_intents", "card_error", "card_declined", 402, "declined");
  });
  const res = await w.send();
  assertEquals([res.status, (await res.json()).code], [409, "card_declined"]);
  assertEquals(w.opened, []);
});

Deno.test("bids: a bank that asks the guest sends no bid until they confirm; the same request then goes out", async () => {
  // Stripe replays the create's first answer; only the read moves on.
  let now = "requires_action";
  const w = sendWorld((method) => ({ id: "seti_1", client_secret: "seti_1_secret", status: method === "GET" ? now : "requires_action" }));
  const first = await w.send();
  assertEquals(first.status, 409);
  const body = await first.json();
  assertEquals([body.code, body.client_secret, body.publishable_key], ["card_action_required", "seti_1_secret", "pk_test_x"]);
  assertEquals(w.opened, []);
  now = "succeeded";
  assertEquals((await w.send()).status, 200);
  assertEquals(w.opened, ["wallet_bid_open"]);
});

Deno.test("bids: a failed confirmation is a decline; Stripe failing is never shown as one", async () => {
  const w = sendWorld((method) => ({ id: "seti_1", status: method === "GET" ? "requires_payment_method" : "requires_action" }));
  assertEquals((await (await w.send()).json()).code, "card_declined");
  assertEquals(w.opened, []);
  const down: StripeCall = () => Promise.reject(new StripeError("setup_intents", "api_error", "", 500, "down"));
  await assertRejects(() => checkCard(down, { customer: "cus", paymentMethod: "pm", consumerId: "c", requestId: REQUEST }), StripeError);
});

// MESITA-6762 (money): a live bid's card changes only after the new card's
// bank said yes; a refused card, or a bid that stopped being live, moves
// nothing.
function cardWorld(si: () => Record<string, unknown>, over: Partial<BidRow> = {}, owner = "cus_guest") {
  const rpcs: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  const tables: Record<string, unknown> = {
    app_config: { feature_flags: { bids: true } },
    consumer_stripe_customers: { stripe_customer: "cus_guest" },
    wallet_bids: bid({ id: BID_ID, consumer_id: "c", livemode: false, status: "live", expires_at: new Date(T0 + 60_000).toISOString(), ...over }),
  };
  const admin = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve({ data: tables[table] ?? null, error: null });
      return q;
    },
    rpc(name: string, args: Record<string, unknown>) {
      rpcs.push({ name, ...args });
      return Promise.resolve({ data: { ok: true, status: "live" }, error: null });
    },
  } as unknown as SupabaseClient;
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    if (path.startsWith("payment_methods/")) return Promise.resolve({ id: "pm_newcard12345", customer: owner, type: "card" });
    try {
      return Promise.resolve(si());
    } catch (err) {
      return Promise.reject(err);
    }
  };
  const change = () =>
    changeBidCard(admin, "c", { requestId: REQUEST, bidId: BID_ID, cardPmId: "pm_newcard12345" }, { stripe, livemode: false, nowMs: T0, publishableKey: "pk_test_x" });
  return { rpcs, calls, change };
}

Deno.test("bids: a new card goes on a live bid once its bank approves it", async () => {
  const w = cardWorld(() => ({ id: "seti_1", status: "succeeded" }));
  const res = await w.change();
  assertEquals([res.status, (await res.json()).card_pm_id], [200, "pm_newcard12345"]);
  assertEquals(w.calls, ["GET payment_methods/pm_newcard12345", "POST setup_intents"]);
  assertEquals(w.rpcs, [{ name: "wallet_bid_set_card", p_consumer_id: "c", p_bid_id: BID_ID, p_card_pm_id: "pm_newcard12345" }]);
});

Deno.test("bids: a refused card, one the bank still asks about, or someone else's leaves the bid's card alone", async () => {
  const refused = cardWorld(() => {
    throw new StripeError("setup_intents", "card_error", "card_declined", 402, "declined");
  });
  assertEquals((await (await refused.change()).json()).code, "card_declined");
  const asks = cardWorld(() => ({ id: "seti_1", status: "requires_action", client_secret: "seti_1_secret" }));
  assertEquals((await (await asks.change()).json()).code, "card_action_required");
  const foreign = cardWorld(() => ({ id: "seti_1", status: "succeeded" }), {}, "cus_other");
  assertEquals((await (await foreign.change()).json()).code, "card_not_found");
  assertEquals([refused.rpcs, asks.rpcs, foreign.rpcs], [[], [], []]);
});

Deno.test("bids: no bank is asked for a bid that is not the guest's or not live", async () => {
  for (const [over, code] of [
    [{ status: "accepting" }, "not_live"],
    [{ expires_at: new Date(T0).toISOString() }, "not_live"],
    [{ consumer_id: "someone" }, "not_found"],
    [{ livemode: true }, "not_found"],
  ] as Array<[Partial<BidRow>, string]>) {
    const w = cardWorld(() => ({ id: "seti_1", status: "succeeded" }), over);
    assertEquals((await (await w.change()).json()).code, code);
    assertEquals([w.calls, w.rpcs], [[], []]);
  }
});
