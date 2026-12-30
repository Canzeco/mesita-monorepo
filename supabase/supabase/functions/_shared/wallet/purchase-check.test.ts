// MESITA-7728 (money): what is true about a purchase a guest was in the middle
// of.
//   1. The same request id again is answered from its own PaymentIntent, only
//      read, and nothing opens.
//   2. "Check my payment" writes nothing, whatever Stripe says.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import type { PurchaseCardRow } from "./purchase-pi.ts";
import { buyVoucher } from "./voucher-buy.ts";
import { checkFields, checkPurchase, intentTruth } from "./purchase-check.ts";
import { readPurchase } from "./purchase-get.ts";

const GUEST = "00000000-0000-4000-8000-0000000a7728";
const REQUEST = "00000000-0000-4000-8000-0000000b7728";
const PURCHASE = "00000000-0000-4000-8000-0000000c7728";
const PLACE = "00000000-0000-4000-8000-0000000d7728";
const ACCT = "acct_place_7728";
const T0 = Date.parse("2026-12-24T18:00:00Z");

// ── 1. The same tap again ──────────────────────────────────────────────────

// The buy itself, on a fake database and a fake Stripe (global fetch). Every table operation, RPC
// and Stripe call is recorded.
const PLACE_ROW = { id: PLACE, name: "Casa", state: "active", currency: "mxn", boost_tier: 0, profile_photo: null };
const leadRow = (over: Record<string, unknown> = {}) => ({
  id: PURCHASE,
  status: "open",
  consumer_id: GUEST,
  place_id: PLACE,
  voucher: "voucher_200",
  amount_cents: 20000,
  bonus_cents: 2000,
  stripe_account_id: ACCT,
  stripe_checkout_session_id: null,
  stripe_payment_intent_id: "pi_7728",
  created_at: new Date(T0 - 60_000).toISOString(),
  basket_lead_id: null,
  pay_source: "card",
  pay_with: null,
  application_fee_cents: null,
  fee_collected: "invoice",
  paid_at: null,
  pay_window_minutes: 10,
  currency: "mxn",
  ...over,
});
/** The database of one buy: the place, the money config, and the guest's
 *  purchase under REQUEST. */
function buyDatabase(row: Record<string, unknown>) {
  return fakeAdmin({
    rpc: (name) => {
      // The one read the replay makes: places a new owner has not settled.
      if (name === "places_awaiting_signature") return { data: [] };
      throw new Error(`no rpc expected: ${name}`);
    },
    table: (op) => {
      if (op.kind !== "select") throw new Error(`no write expected: ${op.kind} on ${op.table}`);
      if (op.table === "places") return { data: PLACE_ROW };
      if (op.table === "app_config") return { data: { money_config: null } };
      if (op.table === "consumer_stripe_customers") return { data: { stripe_customer: "cus_guest" } };
      if (op.table === "place_payment_accounts") return { data: { place_id: PLACE, stripe_account_id: ACCT, livemode: false } };
      if (op.table === "wallet_purchases") {
        // The lead by its request id or its own id; it has no followers.
        if (op.filters.request_id === REQUEST || op.filters.id === PURCHASE) return { data: row };
        return { data: op.single ? null : [] };
      }
      return { data: op.single ? null : [] };
    },
  });
}
/** Runs `fn` with a test Stripe key; Stripe's HTTP is answered here (the
 *  guest's card, and the PaymentIntent as `piStatus`) and every call kept. */
async function withStripe(piStatus: string, fn: (calls: string[]) => Promise<void>) {
  const env = ["PAYMENTS_STRIPE_MODE", "STRIPE_SECRET_KEY_TEST"].map((k) => [k, Deno.env.get(k)] as const);
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  Deno.env.delete("PAYMENTS_STRIPE_MODE");
  Deno.env.set("STRIPE_SECRET_KEY_TEST", "sk_test_payments_off");
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(`${init?.method ?? (input instanceof Request ? input.method : "GET")} ${new URL(url).pathname}`);
    const body = url.includes("/payment_intents/")
      ? { id: "pi_7728", status: piStatus, amount: 20000, currency: "mxn", metadata: { purchase_id: PURCHASE } }
      : { id: "pm_x", type: "card", customer: "cus_guest" };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }) as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}
Deno.test("the same request id again: a purchase that has its PaymentIntent is answered from it; Stripe is only read, and nothing opens", async () => {
  await withStripe("processing", async (calls) => {
    const fake = buyDatabase(leadRow());
    const res = await buyVoucher(fake.client, GUEST, { placeId: PLACE, requestId: REQUEST, items: [{ voucher: "voucher_200", qty: 1 }], origin: null, express: false, cardPmId: "pm_x" });
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, purchase_id: PURCHASE, card: { status: "processing", payment_intent_id: "pi_7728" } });
    assert(calls.includes("GET /v1/payment_intents/pi_7728"), "the purchase's PaymentIntent was not read");
    assertEquals(calls.filter((c) => !c.startsWith("GET ")), []);
    assertEquals(fake.rpcs.map((c) => c.name), ["places_awaiting_signature"]);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  });
});

// ── 2. The check writes nothing ────────────────────────────────────────────

function purchase(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: PURCHASE,
    status: "open",
    consumer_id: GUEST,
    place_id: PLACE,
    voucher: "voucher_200",
    amount_cents: 20000,
    bonus_cents: 2000,
    stripe_account_id: ACCT,
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_7728",
    created_at: new Date(T0 - 60_000).toISOString(),
    ...over,
  };
}
/** A store that can only be read: the check is handed nothing that writes. */
const readOnly = (followers: PurchaseCardRow[] = []) => ({ followers: () => Promise.resolve(followers) });
function stripeSays(status: string | Error) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    calls.push(`${method} ${path} ${(opts as { stripeAccount?: string } | undefined)?.stripeAccount ?? ""}`);
    return status instanceof Error ? Promise.reject(status) : Promise.resolve({ id: "pi_7728", status });
  };
  return { stripe, calls };
}

Deno.test("check: Stripe took the money and the credit is not written: charged, and the only Stripe call is one GET", async () => {
  const s = stripeSays("succeeded");
  assertEquals(await checkPurchase(readOnly(), s.stripe, purchase()), { payment: "charged", can_finish: false, status: "processing" });
  assertEquals(s.calls, [`GET payment_intents/pi_7728 ${ACCT}`]);
});

Deno.test("check: every Stripe status is read with GET only; none cancels, confirms or captures", async () => {
  for (const status of ["succeeded", "canceled", "processing", "requires_action", "requires_confirmation", "requires_payment_method", "requires_capture", "odd"]) {
    const s = stripeSays(status);
    await checkPurchase(readOnly(), s.stripe, purchase());
    assertEquals(s.calls, [`GET payment_intents/pi_7728 ${ACCT}`], status);
  }
});

Deno.test("check: the four truths, and can_finish only with not_charged", () => {
  for (const source of ["card", "express", null, undefined]) {
    assertEquals(intentTruth("succeeded", source).payment, "charged");
    assertEquals(intentTruth("canceled", source), { payment: "not_charged", can_finish: false, status: "failed" });
    for (const waits of ["requires_action", "requires_confirmation"]) {
      assertEquals(intentTruth(waits, source), { payment: "not_charged", can_finish: true, status: "requires_action" });
    }
    for (const open of ["processing", "requires_capture", "odd", undefined, null, 3]) {
      assertEquals(intentTruth(open, source), { payment: "unknown", can_finish: false, status: "processing" });
    }
  }
});

// requires_payment_method is a DECLINE on a saved card (the server confirmed
// the charge itself) and the normal wait on an express purchase (the wallet
// sheet has not confirmed yet).
Deno.test("check: a saved card left at requires_payment_method was declined: not charged, nothing to finish", async () => {
  const declined = { payment: "not_charged", can_finish: false, status: "failed" } as const;
  assertEquals(intentTruth("requires_payment_method", "card"), declined);
  // A row older than pay_source is a saved card.
  assertEquals(intentTruth("requires_payment_method", null), declined);
  assertEquals(intentTruth("requires_payment_method"), declined);
  for (const source of ["card", null, undefined]) {
    const s = stripeSays("requires_payment_method");
    assertEquals(await checkPurchase(readOnly(), s.stripe, purchase({ pay_source: source })), declined);
    assertEquals(s.calls, [`GET payment_intents/pi_7728 ${ACCT}`]);
  }
  assertEquals(checkFields(declined), { payment: "not_charged", can_finish: false, can_buy_again: true });
});

Deno.test("check: an express purchase at requires_payment_method still waits on the wallet sheet: it can be finished", async () => {
  const waits = { payment: "not_charged", can_finish: true, status: "requires_action" } as const;
  assertEquals(intentTruth("requires_payment_method", "express"), waits);
  const s = stripeSays("requires_payment_method");
  assertEquals(await checkPurchase(readOnly(), s.stripe, purchase({ pay_source: "express" })), waits);
  assertEquals(checkFields(waits).can_buy_again, false);
});

Deno.test("check: a stored end is answered without Stripe", async () => {
  const none: StripeCall = () => Promise.reject(new Error("no stripe call expected"));
  for (const paid of ["paid", "refunded", "partly_refunded"]) {
    assertEquals((await checkPurchase(readOnly(), none, purchase({ status: paid }))).payment, "confirmed");
  }
  assertEquals(await checkPurchase(readOnly(), none, purchase({ status: "needs_review", paid_at: new Date(T0).toISOString() })), { payment: "confirmed", can_finish: false, status: "paid" });
  assertEquals(await checkPurchase(readOnly(), none, purchase({ status: "failed" })), { payment: "not_charged", can_finish: false, status: "failed" });
  assertEquals(await checkPurchase(readOnly(), none, purchase({ status: "expired" })), { payment: "not_charged", can_finish: false, status: "expired" });
});

Deno.test("check: unknown when nobody can say: under review and never paid, no PaymentIntent yet, Stripe unreachable", async () => {
  const none: StripeCall = () => Promise.reject(new Error("no stripe call expected"));
  const unknown = { payment: "unknown", can_finish: false, status: "processing" };
  assertEquals(await checkPurchase(readOnly(), none, purchase({ status: "needs_review", paid_at: null })), unknown);
  assertEquals(await checkPurchase(readOnly([purchase({ id: "f", status: "needs_review", paid_at: null })]), none, purchase({ status: "paid" })), unknown);
  assertEquals(await checkPurchase(readOnly(), none, purchase({ status: "opening", stripe_payment_intent_id: null })), unknown);
  assertEquals(await checkPurchase(readOnly(), stripeSays(new Error("network")).stripe, purchase()), unknown);
});

Deno.test("check: another purchase is offered only when this one ended unpaid", () => {
  const ended = { payment: "not_charged", can_finish: false, status: "failed" } as const;
  assertEquals(checkFields(ended), { payment: "not_charged", can_finish: false, can_buy_again: true });
  for (const check of [
    { payment: "not_charged", can_finish: true, status: "requires_action" },
    { payment: "charged", can_finish: false, status: "processing" },
    { payment: "confirmed", can_finish: false, status: "paid" },
    { payment: "unknown", can_finish: false, status: "processing" },
  ] as const) {
    assertEquals(checkFields(check).can_buy_again, false, check.payment);
  }
});

// ── 3. The door itself: consumer-voucher-purchase-get with check: true ─────

/** The read's database: the guest's purchase as `row`.
 *  Every operation is kept; a write or an RPC is answered, never refused, so
 *  the assertions below are what prove none happened. */
function purchaseDatabase(row: PurchaseCardRow) {
  return fakeAdmin({
    rpc: () => ({ data: 0 }),
    table: (op) => {
      if (op.table === "wallet_purchases" && op.kind === "select" && op.filters.id === PURCHASE) return { data: { ...row, origin: null, dispute_status: null } };
      return { data: op.single ? null : [] };
    },
  });
}

Deno.test("purchase-get, check: true: Stripe says paid and the door writes nothing", async () => {
  const fake = purchaseDatabase(purchase());
  const s = stripeSays("succeeded");
  const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, s.stripe);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.payment, body.can_finish, body.can_buy_again, body.status], ["charged", false, false, "processing"]);
  assertEquals(s.calls, [`GET payment_intents/pi_7728 ${ACCT}`]);
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
});

Deno.test("purchase-get, check: true: a purchase already paid re-prices no bill; the plain read does", async () => {
  const paid = purchase({ status: "paid", paid_at: new Date(T0).toISOString() });
  const none: StripeCall = () => Promise.reject(new Error("no stripe call expected"));

  const checked = purchaseDatabase(paid);
  const res = await readPurchase(checked.client, GUEST, { purchase_id: PURCHASE, check: true }, none);
  const body = await res.json();
  assertEquals([res.status, body.payment, body.status, body.can_buy_again], [200, "confirmed", "paid", false]);
  assertEquals(checked.rpcs, []);
  assertEquals(checked.ops.filter((o) => o.kind !== "select"), []);

  // The control: without `check` the same read writes (the bill's re-price).
  const plain = purchaseDatabase(paid);
  assertEquals((await readPurchase(plain.client, GUEST, { purchase_id: PURCHASE }, none)).status, 200);
  assertEquals(plain.rpcs.map((c) => c.name), ["pay_bill_requote"]);
});

Deno.test("purchase-get, check: true: a declined saved card reads not charged, and another purchase may start", async () => {
  const fake = purchaseDatabase(purchase({ pay_source: "card" }));
  const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, stripeSays("requires_payment_method").stripe);
  const body = await res.json();
  assertEquals([body.payment, body.can_finish, body.can_buy_again], ["not_charged", false, true]);
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
});

Deno.test("purchase-get, check: true: another guest's purchase is not found, and Stripe is never asked", async () => {
  const fake = purchaseDatabase(purchase({ consumer_id: "someone-else" }));
  const s = stripeSays("succeeded");
  const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, s.stripe);
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "not_found");
  assertEquals(s.calls, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
});
