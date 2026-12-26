// MESITA-7728 (money): a guest who is mid-purchase when Payments goes off.
//   1. No NEW purchase starts while Payments is off, and no new PaymentIntent:
//      only a request id whose purchase already has its PaymentIntent is
//      still answered from it.
//   2. A payment started before the switch still settles and credits while
//      off: the Connect receiver, the settle cron and the nightly check read
//      no capability.
//   3. "Check my payment" writes nothing, whatever Stripe says.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import type { PurchaseCardRow } from "./purchase-pi.ts";
import { buyVoucher, heldPurchaseDoor } from "./voucher-buy.ts";
import { checkFields, checkPurchase, intentTruth } from "./purchase-check.ts";
import { readPurchase } from "./purchase-get.ts";
import { handleConnectEvent } from "./connect-events.ts";
import type { ConnectEvent } from "./connect-event-shape.ts";
import { type BatchRow, SETTLE_DEFAULTS, settleRow } from "../bills/settle-cron.ts";

const GUEST = "00000000-0000-4000-8000-0000000a7728";
const REQUEST = "00000000-0000-4000-8000-0000000b7728";
const PURCHASE = "00000000-0000-4000-8000-0000000c7728";
const PLACE = "00000000-0000-4000-8000-0000000d7728";
const ACCT = "acct_place_7728";
const T0 = Date.parse("2026-12-24T18:00:00Z");

/** A database where Admin › Capabilities stores Payments as `payments`. */
function switches(payments: boolean, rest: (op: FakeOp) => FakeResult = () => ({ data: null })) {
  return (op: FakeOp): FakeResult => op.table === "app_config" && (op.columns ?? "").includes("capabilities_config") ? { data: { capabilities_config: { payments } } } : rest(op);
}
const requestRow = { id: PURCHASE, voucher: "voucher_200", place_id: PLACE, currency: "mxn", status: "open", stripe_checkout_session_id: null, stripe_payment_intent_id: "pi_7728", pay_source: "card" };
/** The same tap's row before Stripe was ever asked: no PaymentIntent. */
const unopenedRow = { ...requestRow, status: "opening", stripe_payment_intent_id: null };

// ── 1. The door ────────────────────────────────────────────────────────────

Deno.test("Payments off: a new request id is refused 404 not_available, with no write and no RPC", async () => {
  const fake = fakeAdmin({ table: switches(false) });
  const door = await heldPurchaseDoor(fake.client, GUEST, REQUEST);
  assert("refuse" in door);
  assertEquals(door.refuse.status, 404);
  assertEquals(await door.refuse.json(), { ok: false, code: "not_available", capability: "payments", error: "Payments are not available right now." });
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  // The one purchase read is the guest's own, by this request id.
  const read = fake.ops.find((o) => o.table === "wallet_purchases");
  assertEquals(read?.filters, { consumer_id: GUEST, request_id: REQUEST });
});

Deno.test("Payments off: a body with no usable request id is refused without reading any purchase", async () => {
  for (const id of [null, undefined, "", "not-a-uuid", 7, {}]) {
    const fake = fakeAdmin({ table: switches(false) });
    assert("refuse" in (await heldPurchaseDoor(fake.client, GUEST, id)));
    assertEquals(fake.ops.filter((o) => o.table === "wallet_purchases"), []);
  }
});

Deno.test("Payments off: a request id whose purchase has its PaymentIntent passes, and only as that purchase", async () => {
  const fake = fakeAdmin({ table: switches(false, (op) => op.table === "wallet_purchases" ? { data: requestRow } : { data: null }) });
  assertEquals(await heldPurchaseDoor(fake.client, GUEST, REQUEST), { heldOnly: true });
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  // The read asks for the PaymentIntent it decides on.
  assert((fake.ops.find((o) => o.table === "wallet_purchases")?.columns ?? "").includes("stripe_payment_intent_id"));
});

Deno.test("Payments off: a request id whose purchase is still opening, with no PaymentIntent, is refused as a new tap", async () => {
  const fake = fakeAdmin({ table: switches(false, (op) => op.table === "wallet_purchases" ? { data: unopenedRow } : { data: null }) });
  const door = await heldPurchaseDoor(fake.client, GUEST, REQUEST);
  assert("refuse" in door);
  assertEquals(door.refuse.status, 404);
  assertEquals(await door.refuse.json(), { ok: false, code: "not_available", capability: "payments", error: "Payments are not available right now." });
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
});

Deno.test("Payments off: a purchase that left opening is answered even with no PaymentIntent (it can only be read as closed)", async () => {
  const fake = fakeAdmin({ table: switches(false, (op) => op.table === "wallet_purchases" ? { data: { ...unopenedRow, status: "failed" } } : { data: null }) });
  assertEquals(await heldPurchaseDoor(fake.client, GUEST, REQUEST), { heldOnly: true });
});

Deno.test("Payments off: another guest's request id finds nothing and is refused", async () => {
  const fake = fakeAdmin({
    table: switches(false, (op) => op.table === "wallet_purchases" && op.filters.consumer_id === "someone-else" ? { data: requestRow } : { data: null }),
  });
  assert("refuse" in (await heldPurchaseDoor(fake.client, GUEST, REQUEST)));
});

Deno.test("Payments on: the door passes every tap and reads no purchase", async () => {
  const fake = fakeAdmin({ table: switches(true) });
  assertEquals(await heldPurchaseDoor(fake.client, GUEST, REQUEST), { heldOnly: false });
  assertEquals(fake.ops.filter((o) => o.table === "wallet_purchases"), []);
});

// The buy itself, told that only a held purchase may answer (heldOnly), on a
// fake database and a fake Stripe (global fetch). Every table operation, RPC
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
 *  purchase under REQUEST (`row`; null when the request id has none). */
function buyDatabase(row: Record<string, unknown> | null, strict = true) {
  return fakeAdmin({
    rpc: (name) => {
      // The one read the replay makes: places a new owner has not settled.
      if (name === "places_awaiting_signature") return { data: [] };
      if (strict) throw new Error(`no rpc expected: ${name}`);
      return { data: null };
    },
    table: (op) => {
      if (op.kind !== "select" && strict) throw new Error(`no write expected: ${op.kind} on ${op.table}`);
      if (op.table === "places") return { data: PLACE_ROW };
      if (op.table === "app_config") return { data: { money_config: null, capabilities_config: { payments: false } } };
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
const heldBuy = (admin: Parameters<typeof buyVoucher>[0], heldOnly = true) =>
  buyVoucher(admin, GUEST, { placeId: PLACE, requestId: REQUEST, items: [{ voucher: "voucher_200", qty: 1 }], origin: null, express: false, cardPmId: "pm_x", heldOnly });
const NOT_AVAILABLE = { ok: false, code: "not_available", capability: "payments", error: "Payments are not available right now." };

Deno.test("held only: a request id with no purchase is 404 not_available; no row, no limit slot, no Stripe call", async () => {
  await withStripe("processing", async (calls) => {
    const fake = buyDatabase(null);
    const res = await heldBuy(fake.client);
    assertEquals(res.status, 404);
    assertEquals(await res.json(), NOT_AVAILABLE);
    assertEquals(calls, []);
    assertEquals(fake.rpcs, []);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
    // It stopped before the offer was read: no gate of a new purchase ran.
    assertEquals(fake.ops.filter((o) => o.table === "place_settings" || o.table === "place_payment_accounts"), []);
  });
});

Deno.test("held only: a purchase still opening with no PaymentIntent is 404 not_available; no PaymentIntent is created or confirmed", async () => {
  await withStripe("processing", async (calls) => {
    const fake = buyDatabase(leadRow({ status: "opening", stripe_payment_intent_id: null }));
    const res = await heldBuy(fake.client);
    assertEquals(res.status, 404);
    assertEquals(await res.json(), NOT_AVAILABLE);
    assertEquals(calls, []);
    assertEquals(fake.rpcs, []);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  });
});

Deno.test("held only: a purchase that has its PaymentIntent is answered from it; Stripe is only read, and nothing opens", async () => {
  await withStripe("processing", async (calls) => {
    const fake = buyDatabase(leadRow());
    const res = await heldBuy(fake.client);
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, purchase_id: PURCHASE, card: { status: "processing", payment_intent_id: "pi_7728" } });
    assert(calls.includes("GET /v1/payment_intents/pi_7728"), "the purchase's PaymentIntent was not read");
    assertEquals(calls.filter((c) => !c.startsWith("GET ")), []);
    assertEquals(fake.rpcs.map((c) => c.name), ["places_awaiting_signature"]);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  });
});

// The control: the very purchase refused above is the one the buy would send
// to Stripe with Payments on. Without the stop it creates a PaymentIntent.
Deno.test("not held only: the same opening purchase goes on to Stripe (so the stop above is what holds it)", async () => {
  await withStripe("processing", async (calls) => {
    const fake = buyDatabase(leadRow({ status: "opening", stripe_payment_intent_id: null }), false);
    await heldBuy(fake.client, false).then((r) => r.body?.cancel(), () => undefined);
    assert(calls.some((c) => c.startsWith("POST ")), `nothing was sent to Stripe: ${calls.join(", ")}`);
  });
});

// ── 2. Money in flight lands while Payments is off ─────────────────────────

Deno.test("Payments off: the Connect receiver still credits a purchase paid at Stripe", async () => {
  const fake = fakeAdmin({
    table: switches(false, (op) => op.table === "place_payment_accounts" && op.kind === "select" ? { data: { place_id: PLACE, stripe_account_id: ACCT, livemode: false, last_event_created: null } } : { data: null }),
    rpc: () => ({ data: { ok: true, outcome: "credited" } }),
  });
  const event: ConnectEvent = {
    id: "evt_7728_completed",
    type: "checkout.session.completed",
    account: ACCT,
    livemode: false,
    created: 1_800_000_000,
    data: { object: { id: "cs_7728", metadata: { purchase_id: PURCHASE, voucher: "voucher_200" }, payment_status: "paid", payment_intent: "pi_7728" } },
  };
  const noStripe: StripeCall = () => Promise.reject(new Error("no stripe call expected"));
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event);
  assertEquals(r.body, { ok: true, purchase_id: PURCHASE, outcome: "credited" });
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_credit_purchase"]);
});

Deno.test("Payments off: the settle cron still credits an open purchase Stripe says is paid", async () => {
  const credited: string[] = [];
  const fake = fakeAdmin({
    // The cron's one read of the purchase: the PaymentIntent it was paid by.
    table: switches(false, (op) => op.table === "wallet_purchases" && op.kind === "select" ? { data: { stripe_payment_intent_id: "pi_7728" } } : { data: null, count: 0 }),
    rpc: (name, args) => {
      if (name === "wallet_credit_purchase") credited.push(String(args.p_purchase_id));
      return { data: { ok: true, outcome: "credited" } };
    },
  });
  const row: BatchRow = {
    kind: "purchase",
    id: PURCHASE,
    consumer_id: GUEST,
    place_id: PLACE,
    stripe_checkout_session_id: null,
    stripe_account_id: ACCT,
    created_at: new Date(T0 - 60_000).toISOString(),
    expires_at: null,
    settle_tries: 1,
    status: "open",
    voucher: "voucher_200",
    livemode: false,
  };
  const stripe: StripeCall = (method, path) => {
    assertEquals([method, path], ["GET", "payment_intents/pi_7728"]);
    return Promise.resolve({ id: "pi_7728", status: "succeeded", application_fee_amount: 1000, metadata: { purchase_id: PURCHASE } });
  };
  assertEquals(await settleRow({ admin: fake.client, stripe, livemode: false, now: () => T0 }, SETTLE_DEFAULTS, row), "credited");
  assertEquals(credited, [PURCHASE]);
});

// The receiver, the settle cron and the nightly check, with the modules that
// decide what they write: none asks a switch. (The nightly check only runs
// wallet_reconcile_run and a read-only report; it credits nothing.)
const SETTLERS = [
  "webhook-stripe-event/index.ts",
  "cron-wallet-settle/index.ts",
  "cron-wallet-reconcile/index.ts",
  "_shared/wallet/connect-events.ts",
  "_shared/wallet/connect-event-dispatch.ts",
  "_shared/wallet/connect-event-ledger.ts",
  "_shared/wallet/purchase-pi.ts",
  "_shared/wallet/voucher-purchase.ts",
  "_shared/wallet/special-reconcile.ts",
  "_shared/bills/settle-cron.ts",
  "_shared/bills/settle-payment.ts",
];
Deno.test("no path that settles money asks a capability switch", async () => {
  for (const file of SETTLERS) {
    const src = await Deno.readTextFile(new URL(`../../${file}`, import.meta.url));
    assert(src.length > 200, `${file} was not read`);
    assert(!/capabilityRefusal|capabilityOn|readCapabilities|readSwitches|heldPurchaseDoor|capabilities_config/.test(src), `${file} asks a capability switch`);
  }
});

// ── 3. The check writes nothing ────────────────────────────────────────────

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
  // Another purchase may start only when the server reads Payments on.
  assertEquals(await checkFields(fakeAdmin({ table: switches(true) }).client, declined), { payment: "not_charged", can_finish: false, can_buy_again: true });
  assertEquals(await checkFields(fakeAdmin({ table: switches(false) }).client, declined), { payment: "not_charged", can_finish: false, can_buy_again: false });
});

Deno.test("check: an express purchase at requires_payment_method still waits on the wallet sheet: it can be finished", async () => {
  const waits = { payment: "not_charged", can_finish: true, status: "requires_action" } as const;
  assertEquals(intentTruth("requires_payment_method", "express"), waits);
  const s = stripeSays("requires_payment_method");
  assertEquals(await checkPurchase(readOnly(), s.stripe, purchase({ pay_source: "express" })), waits);
  assertEquals((await checkFields(fakeAdmin({ table: switches(true) }).client, waits)).can_buy_again, false);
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

Deno.test("check: another purchase is offered only when this one ended unpaid AND Payments is on now", async () => {
  const ended = { payment: "not_charged", can_finish: false, status: "failed" } as const;
  const on = fakeAdmin({ table: switches(true) });
  const off = fakeAdmin({ table: switches(false) });
  assertEquals(await checkFields(on.client, ended), { payment: "not_charged", can_finish: false, can_buy_again: true });
  assertEquals(await checkFields(off.client, ended), { payment: "not_charged", can_finish: false, can_buy_again: false });
  for (const check of [
    { payment: "not_charged", can_finish: true, status: "requires_action" },
    { payment: "charged", can_finish: false, status: "processing" },
    { payment: "confirmed", can_finish: false, status: "paid" },
    { payment: "unknown", can_finish: false, status: "processing" },
  ] as const) {
    assertEquals((await checkFields(on.client, check)).can_buy_again, false, check.payment);
  }
  // The check reads the switch and writes nothing.
  assertEquals([...on.ops, ...off.ops].filter((o) => o.kind !== "select"), []);
  assertEquals([...on.rpcs, ...off.rpcs], []);
});

// ── 4. The door itself: consumer-voucher-purchase-get with check: true ─────

/** The read's database: the guest's purchase as `row`, Payments as `payments`.
 *  Every operation is kept; a write or an RPC is answered, never refused, so
 *  the assertions below are what prove none happened. */
function purchaseDatabase(row: PurchaseCardRow, payments: boolean) {
  return fakeAdmin({
    rpc: () => ({ data: 0 }),
    table: switches(payments, (op) => {
      if (op.table === "wallet_purchases" && op.kind === "select" && op.filters.id === PURCHASE) return { data: { ...row, origin: null, dispute_status: null } };
      return { data: op.single ? null : [] };
    }),
  });
}

Deno.test("purchase-get, check: true: Stripe says paid and the door writes nothing, with Payments on or off", async () => {
  for (const payments of [true, false]) {
    const fake = purchaseDatabase(purchase(), payments);
    const s = stripeSays("succeeded");
    const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, s.stripe);
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals([body.payment, body.can_finish, body.can_buy_again, body.status], ["charged", false, false, "processing"]);
    assertEquals(s.calls, [`GET payment_intents/pi_7728 ${ACCT}`]);
    assertEquals(fake.rpcs, []);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  }
});

Deno.test("purchase-get, check: true: a purchase already paid re-prices no bill; the plain read does", async () => {
  const paid = purchase({ status: "paid", paid_at: new Date(T0).toISOString() });
  const none: StripeCall = () => Promise.reject(new Error("no stripe call expected"));

  const checked = purchaseDatabase(paid, false);
  const res = await readPurchase(checked.client, GUEST, { purchase_id: PURCHASE, check: true }, none);
  const body = await res.json();
  assertEquals([res.status, body.payment, body.status, body.can_buy_again], [200, "confirmed", "paid", false]);
  assertEquals(checked.rpcs, []);
  assertEquals(checked.ops.filter((o) => o.kind !== "select"), []);

  // The control: without `check` the same read writes (the bill's re-price).
  const plain = purchaseDatabase(paid, false);
  assertEquals((await readPurchase(plain.client, GUEST, { purchase_id: PURCHASE }, none)).status, 200);
  assertEquals(plain.rpcs.map((c) => c.name), ["pay_bill_requote"]);
});

Deno.test("purchase-get, check: true: a declined saved card reads not charged, and another purchase only with Payments on", async () => {
  for (const payments of [true, false]) {
    const fake = purchaseDatabase(purchase({ pay_source: "card" }), payments);
    const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, stripeSays("requires_payment_method").stripe);
    const body = await res.json();
    assertEquals([body.payment, body.can_finish, body.can_buy_again], ["not_charged", false, payments]);
    assertEquals(fake.rpcs, []);
    assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
  }
});

Deno.test("purchase-get, check: true: another guest's purchase is not found, and Stripe is never asked", async () => {
  const fake = purchaseDatabase(purchase({ consumer_id: "someone-else" }), true);
  const s = stripeSays("succeeded");
  const res = await readPurchase(fake.client, GUEST, { purchase_id: PURCHASE, check: true }, s.stripe);
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "not_found");
  assertEquals(s.calls, []);
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
});
