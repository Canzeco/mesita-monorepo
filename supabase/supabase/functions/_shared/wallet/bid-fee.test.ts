// MESITA-6648 (money): the monthly charge of Mesita's 10% on bids. The sum and
// the one-row-one-charge rule live in SQL (bid_fee.test.sql); here, the
// month cut, the idempotency key, each charge outcome and the pause.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  type BidFeeCharge,
  bidFeeViewOf,
  chargeKey,
  chargeStatement,
  cutBefore,
  retryAfterCard,
  runBidFeeCharges,
  statusOfIntent,
} from "./bid-fee.ts";

const NOW = new Date("2027-02-03T18:00:00Z");

Deno.test("the cut is 00:00 on the 1st in Mexico City, as UTC", () => {
  assertEquals(cutBefore(NOW).toISOString(), "2027-02-01T06:00:00.000Z");
  // 23:30 on Jan 31 in Mexico City is still January: the cut is Jan 1.
  assertEquals(cutBefore(new Date("2027-02-01T05:30:00Z")).toISOString(), "2027-01-01T06:00:00.000Z");
  assertEquals(cutBefore(new Date("2027-02-01T06:00:00Z")).toISOString(), "2027-02-01T06:00:00.000Z");
});

Deno.test("one idempotency key per charge and attempt", () => {
  assertEquals(chargeKey("c1", 1), "bid-fee:c1:1");
  assertEquals(chargeKey("c1", 2) === chargeKey("c1", 1), false);
});

Deno.test("a PaymentIntent's status as the charge's", () => {
  assertEquals(statusOfIntent({ status: "succeeded" }), "paid");
  assertEquals(statusOfIntent({ status: "requires_payment_method" }), "failed");
  assertEquals(statusOfIntent({ status: "requires_action" }), "failed");
  assertEquals(statusOfIntent({ status: "processing" }), "pending");
  assertEquals(statusOfIntent({}), "pending");
});

type Write = { table: string; patch: Record<string, unknown> };

function fakeAdmin(opts: {
  card?: { stripe_customer: string; payment_method: string | null } | null;
  due?: string[];
  open?: BidFeeCharge | null;
  unpaid?: BidFeeCharge | null;
}) {
  const writes: Write[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = new Proxy(q, {
      get(_t, prop) {
        if (prop === "maybeSingle") {
          return () =>
            Promise.resolve({
              data: table === "place_fee_cards" ? (opts.card ?? null) : (opts.unpaid ?? null),
              error: null,
            });
        }
        if (prop === "then") return undefined;
        return () => self;
      },
    });
    return self;
  };
  const admin = {
    from(table: string) {
      return {
        select: () => chain(table),
        update(patch: Record<string, unknown>) {
          writes.push({ table, patch });
          return { eq: () => Promise.resolve({ error: null }) };
        },
      };
    },
    rpc(fn: string, args: Record<string, unknown>) {
      rpcs.push({ fn, args });
      if (fn === "place_bid_fee_due") return Promise.resolve({ data: opts.due ?? [], error: null });
      if (fn === "place_bid_fee_statement_open") return Promise.resolve({ data: { ok: true, charge: opts.open ?? null }, error: null });
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, writes, rpcs };
}

function fakeStripe(answer: Record<string, unknown> | Error) {
  const calls: { method: string; path: string; params?: Record<string, unknown>; key?: string }[] = [];
  const stripe: StripeCall = (method, path, params, o) => {
    calls.push({ method, path, params, key: o?.idempotencyKey });
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { stripe, calls };
}

const CHARGE: BidFeeCharge = {
  id: "c1",
  place_id: "p1",
  livemode: false,
  currency: "mxn",
  amount_cents: 60_000,
  status: "pending",
  attempts: 0,
  stripe_payment_intent_id: null,
  last_error: null,
};
const CARD = { stripe_customer: "cus_1", payment_method: "pm_1" };

Deno.test("a charge that succeeds is paid, off-session on the place's card, with the attempt's key", async () => {
  const { admin, writes } = fakeAdmin({ card: CARD });
  const { stripe, calls } = fakeStripe({ id: "pi_1", status: "succeeded" });
  const status = await chargeStatement({ admin, stripe, livemode: false, now: () => NOW }, CHARGE);
  assertEquals(status, "paid");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].path, "payment_intents");
  assertEquals(calls[0].key, "bid-fee:c1:1");
  assertEquals(calls[0].params?.amount, 60_000);
  assertEquals(calls[0].params?.customer, "cus_1");
  assertEquals(calls[0].params?.payment_method, "pm_1");
  assertEquals(calls[0].params?.off_session, true);
  const last = writes.at(-1)!.patch;
  assertEquals([last.status, last.stripe_payment_intent_id, last.paid_at], ["paid", "pi_1", NOW.toISOString()]);
});

Deno.test("no card: no Stripe call, the charge is no_card (the place pauses)", async () => {
  const { admin, writes } = fakeAdmin({ card: null });
  const { stripe, calls } = fakeStripe({});
  assertEquals(await chargeStatement({ admin, stripe, livemode: false, now: () => NOW }, CHARGE), "no_card");
  assertEquals(calls.length, 0);
  assertEquals(writes.at(-1)!.patch.status, "no_card");
});

Deno.test("a decline is failed (the place pauses); the second attempt has a new key", async () => {
  const { admin, writes } = fakeAdmin({ card: CARD });
  const { stripe, calls } = fakeStripe(new StripeError("payment_intents", "card_error", "card_declined", 402, "declined"));
  const status = await chargeStatement({ admin, stripe, livemode: false, now: () => NOW }, { ...CHARGE, status: "failed", attempts: 1 });
  assertEquals(status, "failed");
  assertEquals(calls[0].key, "bid-fee:c1:2");
  assertEquals([writes.at(-1)!.patch.status, writes.at(-1)!.patch.last_error], ["failed", "card_declined"]);
});

Deno.test("Stripe down is not a decline: it throws and the charge stays as it was", async () => {
  const { admin, writes } = fakeAdmin({ card: CARD });
  const { stripe } = fakeStripe(new StripeError("payment_intents", "api_error", "", 500, "down"));
  await assertRejects(() => chargeStatement({ admin, stripe, livemode: false, now: () => NOW }, CHARGE));
  assertEquals(writes.some((w) => w.patch.status === "failed"), false);
});

Deno.test("a charge still processing is read back, never charged again", async () => {
  const { admin } = fakeAdmin({ card: CARD });
  const { stripe, calls } = fakeStripe({ id: "pi_1", status: "succeeded" });
  const status = await chargeStatement(
    { admin, stripe, livemode: false, now: () => NOW },
    { ...CHARGE, attempts: 1, stripe_payment_intent_id: "pi_1" },
  );
  assertEquals(status, "paid");
  assertEquals([calls[0].method, calls[0].path], ["GET", "payment_intents/pi_1"]);
});

Deno.test("a paid charge is never charged", async () => {
  const { admin } = fakeAdmin({ card: CARD });
  const { stripe, calls } = fakeStripe({});
  assertEquals(await chargeStatement({ admin, stripe, livemode: false, now: () => NOW }, { ...CHARGE, status: "paid" }), "paid");
  assertEquals(calls.length, 0);
});

Deno.test("the run states each due place before this month's cut and charges it", async () => {
  const { admin, rpcs } = fakeAdmin({ card: CARD, due: ["p1"], open: CHARGE });
  const { stripe } = fakeStripe({ id: "pi_1", status: "succeeded" });
  const report = await runBidFeeCharges({ admin, stripe, livemode: false, now: () => NOW });
  assertEquals([report.places, report.cut, report.paid, report.errors.length], [1, 1, 1, 0]);
  const open = rpcs.find((r) => r.fn === "place_bid_fee_statement_open")!;
  assertEquals(open.args.p_before, "2027-02-01T06:00:00.000Z");
  assertEquals(open.args.p_min_cents, 1000);
});

Deno.test("nothing owed yet (under the minimum): no charge", async () => {
  const { admin } = fakeAdmin({ card: CARD, due: ["p1"], open: null });
  const { stripe, calls } = fakeStripe({});
  const report = await runBidFeeCharges({ admin, stripe, livemode: false, now: () => NOW });
  assertEquals([report.places, report.paid, calls.length], [1, 0, 0]);
});

Deno.test("adding a card retries the unpaid charge at once", async () => {
  const { admin } = fakeAdmin({ card: CARD, unpaid: { ...CHARGE, status: "no_card" } });
  const { stripe, calls } = fakeStripe({ id: "pi_2", status: "succeeded" });
  assertEquals(await retryAfterCard({ admin, stripe, livemode: false, now: () => NOW }, "p1"), "paid");
  assertEquals(calls.length, 1);
});

Deno.test("the Payments view: owed = unstated + open; failed or no card is paused", () => {
  const v = bidFeeViewOf({ unstated_cents: 5_000, open: { amount_cents: 60_000, status: "failed", tried_at: null }, card: null });
  assertEquals([v.owed_cents, v.paused, v.card], [65_000, true, null]);
  assertEquals(bidFeeViewOf({ unstated_cents: 0, open: { amount_cents: 60_000, status: "pending" } }).paused, false);
  assertEquals(bidFeeViewOf(null).owed_cents, 0);
});
