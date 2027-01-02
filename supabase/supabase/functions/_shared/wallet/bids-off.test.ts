// MESITA-8235 (money, unwanted writes): with the `bids` flag off no bid can be
// sent or accepted, so no card is ever asked or charged for one; the guest can
// still take a live bid back; and past bids stay readable, with no place to
// send one to and nothing live.

import { assertEquals } from "jsr:@std/assert@1";
import { acceptBid, declineBid } from "./bid-accept.ts";
import { cancelBid, changeBidCard, listGuestBids, sendBid } from "./bid-guest.ts";
import { listPlaceBids } from "./bids.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const GUEST = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2027-01-02T18:00:00Z");

const row = (id: string, status: string) => ({
  id,
  consumer_id: GUEST,
  livemode: false,
  currency: "mxn",
  amount_cents: 20_000,
  start_bps: 3000,
  floor_bps: 3000,
  decay_bps_per_min: 0,
  expires_at: new Date(NOW + 60_000).toISOString(),
  show_profile: false,
  card_pm_id: "pm_1",
  status,
  accepted_place_id: null,
  accepted_at: null,
  accepted_bonus_bps: null,
  bonus_cents: null,
  purchase_id: null,
  failure_code: null,
  ended_at: null,
  created_at: new Date(NOW - 60_000).toISOString(),
  wallet_purchases: null,
  wallet_bid_places: [{ place_id: PLACE, answer: null }],
});
const ENDED = row("33333333-3333-4333-8333-333333333333", "expired");
const LIVE = row("44444444-4444-4444-8444-444444444444", "live");

function world(bids: ReturnType<typeof row>[]) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "app_config") return { data: { feature_flags: { bids: false }, money_config: {} } };
      if (op.table === "wallet_bids") {
        // The place's live read asks for live and accepting; its history leaves them out.
        if (op.filters["status:in"]) return { data: bids.filter((b) => b.status === "live") };
        if (op.filters["status:not"]) return { data: bids.filter((b) => b.status !== "live") };
        return { data: bids };
      }
      // The place's numbers, one row per bid sent here.
      if (op.table === "wallet_bid_places" && op.filters.place_id) return { data: bids.map((b) => ({ bid_id: b.id, wallet_bids: b })) };
      return { data: null };
    },
    rpc: (name: string): FakeResult => (name === "wallet_bid_cancel" ? { data: { ok: true } } : { data: null }),
  });
}

const noStripe: StripeCall = (method, path) => {
  throw new Error(`Stripe was called: ${method} ${path}`);
};

Deno.test("bids off: Send, Change card, Accept and Not now answer 404 and touch neither Stripe nor a bid", async () => {
  const w = world([LIVE]);
  const deps = { stripe: noStripe, livemode: false, nowMs: NOW };
  const answers = [
    await sendBid(w.client, GUEST, { requestId: PLACE, amountCents: 20_000, currency: "mxn", placeIds: [PLACE], cardPmId: "pm_1", showProfile: false }, deps),
    await changeBidCard(w.client, GUEST, { requestId: PLACE, bidId: LIVE.id, cardPmId: "pm_2" }, deps),
    await acceptBid(w.client, PLACE, LIVE.id, { stripe: noStripe }),
    await declineBid(w.client, PLACE, LIVE.id, GUEST),
  ];
  for (const res of answers) assertEquals([res.status, (await res.json()).code], [404, "not_available"]);
  assertEquals(w.ops.every((op) => op.table === "app_config"), true);
  assertEquals(w.rpcs, []);
});

Deno.test("bids off: Cancel still takes a live bid back", async () => {
  const res = await cancelBid(world([LIVE]).client, GUEST, LIVE.id);
  assertEquals([res.status, (await res.json()).status], [200, "cancelled"]);
});

Deno.test("bids off: a guest with bids reads them with no place to send one to; a guest with none gets 404", async () => {
  const res = await listGuestBids(world([ENDED]).client, GUEST, NOW);
  const body = await res.json();
  assertEquals([res.status, body.places, body.bids.map((b: { id: string }) => b.id)], [200, [], [ENDED.id]]);
  assertEquals((await listGuestBids(world([]).client, GUEST, NOW)).status, 404);
});

Deno.test("bids off: a place reads its past bids with nothing live; the live read and a place never sent one get 404", async () => {
  const full = { scope: "full" as const, before: null };
  const res = await listPlaceBids(world([ENDED, LIVE]).client, PLACE, full, NOW);
  const body = await res.json();
  assertEquals([res.status, body.live, body.history.map((b: { id: string }) => b.id)], [200, [], [ENDED.id]]);
  assertEquals((await listPlaceBids(world([ENDED, LIVE]).client, PLACE, { scope: "live", before: null }, NOW)).status, 404);
  assertEquals((await listPlaceBids(world([]).client, PLACE, full, NOW)).status, 404);
});
