import { assertEquals } from "jsr:@std/assert@1";
import { type AdminBidLink, type AdminBidRow, adminBidFee, adminBidRow, adminBidState, readBidListRequest } from "./bids-list.ts";

const SENT = "2026-12-22T18:00:00.000Z";
const NOW = Date.parse("2026-12-22T18:02:18.000Z");
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function bid(over: Partial<AdminBidRow> = {}): AdminBidRow {
  return {
    id: "0e293474-c832-4528-a095-81ef71a78673",
    consumer_id: null,
    currency: "mxn",
    amount_cents: 200000,
    start_bps: 6000,
    floor_bps: 6000,
    decay_bps_per_min: 0,
    expires_at: "2026-12-22T18:10:00.000Z",
    status: "live",
    accepted_place_id: null,
    accepted_at: null,
    accepted_bonus_bps: null,
    bonus_cents: null,
    ended_at: null,
    created_at: SENT,
    wallet_purchases: null,
    ...over,
  };
}
const link = (place_id: string, answer: string | null = null, answered_at: string | null = null): AdminBidLink => ({ bid_id: "b", place_id, answer, answered_at });
const row = (b: AdminBidRow, links: AdminBidLink[], nowMs = NOW) => adminBidRow(b, links, nowMs, (id) => (id === P1 ? "Bardot" : "Orinoco"), "Ana P.");

// The filter and the cursor reach a PostgREST `or` string.
Deno.test("admin bids request: only a known filter, a timestamp and a uuid pass", () => {
  const id = "0e293474-c832-4528-a095-81ef71a78673";
  assertEquals(readBidListRequest({}), { filter: "all", before: null });
  assertEquals(readBidListRequest({ filter: "ended", before: { created_at: SENT, id } }), { filter: "ended", before: { created_at: SENT, id } });
  assertEquals("error" in readBidListRequest({ filter: "live" }), true);
  assertEquals("error" in readBidListRequest({ before: { created_at: '2026-12-17",id.neq."', id } }), true);
  assertEquals("error" in readBidListRequest({ before: { created_at: SENT, id: "1),or(id.neq.1" } }), true);
});

Deno.test("admin bid state: every stored status, and a live bid past its time reads ended", () => {
  const at = (status: string, expires_at = "2026-12-22T18:10:00.000Z") => adminBidState({ status, expires_at }, NOW);
  assertEquals(at("live"), "waiting");
  assertEquals(at("live", "2026-12-22T18:02:18.000Z"), "ended");
  assertEquals(at("accepting"), "accepting");
  assertEquals(at("accepted"), "accepted");
  assertEquals(at("expired"), "ended");
  assertEquals(at("cancelled"), "cancelled");
  assertEquals(at("failed"), "failed");
});

Deno.test("admin bid fee: the purchase row's own amount, never worked out from the price", () => {
  // A stored fee that is not 5% of anything is shown as stored.
  assertEquals(adminBidFee("accepted", { status: "paid", application_fee_cents: 12345, fee_collected: "application_fee", stripe_payment_intent_id: "pi_1" }), {
    fee_cents: 12345,
    fee_collected: true,
  });
  // Stored, but the charge did not carry it: Mesita did not receive it.
  assertEquals(adminBidFee("accepted", { status: "paid", application_fee_cents: 10000, fee_collected: "invoice", stripe_payment_intent_id: "pi_1" }), {
    fee_cents: 10000,
    fee_collected: false,
  });
  // No place accepted: no fee, whatever a row says.
  assertEquals(adminBidFee("accepted", null), { fee_cents: null, fee_collected: false });
  for (const state of ["waiting", "accepting", "ended", "cancelled", "failed"] as const) {
    assertEquals(adminBidFee(state, { status: "opening", application_fee_cents: 10000, fee_collected: "application_fee", stripe_payment_intent_id: null }), {
      fee_cents: null,
      fee_collected: false,
    });
  }
});

Deno.test("admin bid row: a waiting Big Bid carries its fixed bonus and no money", () => {
  const r = row(bid(), [link(P1), link(P2, "not_now", "2026-12-22T18:00:40.000Z")]);
  assertEquals([r.state, r.size, r.bonus_bps, r.bonus_cents, r.credit_cents], ["waiting", "big", 6000, 120000, 320000]);
  assertEquals([r.seconds, r.seconds_left, r.places_count], [null, 462, 2]);
  assertEquals([r.fee_cents, r.fee_collected, r.accepted_by, r.bonus_available_at, r.payment_intent], [null, false, null, null, null]);
  assertEquals(r.places.map((p) => [p.name, p.answer, p.seconds]), [["Bardot", "waiting", null], ["Orinoco", "not_now", 40]]);
});

Deno.test("admin bid row: an accepted bid reads the won bonus, the stored fee and the time to accept", () => {
  const accepted_at = "2026-12-22T18:02:10.000Z";
  const b = bid({
    status: "accepted",
    accepted_place_id: P1,
    accepted_at,
    accepted_bonus_bps: 6000,
    bonus_cents: 120000,
    ended_at: accepted_at,
    wallet_purchases: { status: "paid", application_fee_cents: 10000, fee_collected: "application_fee", stripe_payment_intent_id: "pi_9" },
  });
  const r = row(b, [link(P1, "accepted", accepted_at), link(P2)], Date.parse("2026-12-22T19:00:00.000Z"));
  assertEquals([r.state, r.accepted_by, r.seconds, r.seconds_left], ["accepted", "Bardot", 130, 0]);
  assertEquals([r.amount_cents, r.bonus_cents, r.credit_cents, r.fee_cents, r.fee_collected], [200000, 120000, 320000, 10000, true]);
  assertEquals([r.payment_intent, r.purchase_status], ["pi_9", "paid"]);
  assertEquals(r.places.map((p) => [p.answer, p.seconds]), [["accepted", 130], ["no_answer", null]]);
  // A bid won before answers were stored still names its winner.
  assertEquals(row(b, [link(P1), link(P2)]).places.map((p) => [p.answer, p.answered_at]), [["accepted", accepted_at], ["no_answer", null]]);
});

Deno.test("admin bid row: an ended bid reads its whole life, a cancelled one the time to the cancel", () => {
  const ended = row(bid({ status: "expired", ended_at: "2026-12-22T18:10:03.000Z" }), [link(P1), link(P2, "card_declined", "2026-12-22T18:05:00.000Z")], Date.parse("2026-12-22T20:00:00.000Z"));
  assertEquals([ended.state, ended.seconds, ended.seconds_left, ended.fee_cents], ["ended", 603, 0, null]);
  assertEquals(ended.places.map((p) => p.answer), ["no_answer", "card_declined"]);
  // Past its time, the cron not yet run: its life is to expires_at.
  assertEquals(row(bid(), [], Date.parse("2026-12-22T18:10:30.000Z")).seconds, 600);
  const cancelled = row(bid({ status: "cancelled", ended_at: "2026-12-22T18:01:15.000Z" }), [link(P1)]);
  assertEquals([cancelled.state, cancelled.seconds, cancelled.places[0].answer], ["cancelled", 75, "no_answer"]);
});
