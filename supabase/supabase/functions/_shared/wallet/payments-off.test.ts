// MESITA-7728 (money): a guest who is mid-purchase when Payments goes off.
//   1. No NEW purchase starts while Payments is off; a request id that
//      already has the guest's purchase is still answered from it.
//   2. A payment started before the switch still settles and credits while
//      off: the Connect receiver, the settle cron and the nightly check read
//      no capability.
//   3. "Check my payment" writes nothing, whatever Stripe says.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import type { PurchaseCardRow } from "./purchase-pi.ts";
import { heldPurchaseDoor } from "./voucher-buy.ts";
import { checkFields, checkPurchase, intentTruth } from "./purchase-check.ts";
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
const requestRow = { id: PURCHASE, voucher: "voucher_200", place_id: PLACE, currency: "mxn", status: "open", stripe_checkout_session_id: null, pay_source: "card" };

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

Deno.test("Payments off: a request id that has this guest's purchase passes, and only as that purchase", async () => {
  const fake = fakeAdmin({ table: switches(false, (op) => op.table === "wallet_purchases" ? { data: requestRow } : { data: null }) });
  assertEquals(await heldPurchaseDoor(fake.client, GUEST, REQUEST), { heldOnly: true });
  assertEquals(fake.ops.filter((o) => o.kind !== "select"), []);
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

Deno.test("the buy opens nothing past the replay when only a held purchase may answer", async () => {
  const src = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const replayEnds = src.indexOf("if (input.heldOnly) return json(capabilityOffBody(\"payments\"), 404);");
  assert(replayEnds > src.indexOf("const replay = await readRequestRow(admin, userId, requestId);"), "heldOnly is not asked after the replay");
  for (const next of ["takeVoucherBuySlot(admin, userId, requestId)", "openVoucherCard(admin, stripe", "voucherOffer(admin, place"]) {
    assert(src.indexOf(next, replayEnds) > replayEnds && src.slice(src.indexOf("export async function buyVoucher"), replayEnds).indexOf(next) < 0, `${next} can run before the heldOnly stop`);
  }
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
    table: switches(false, () => ({ data: null, count: 0 })),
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
    stripe_checkout_session_id: "cs_7728",
    stripe_account_id: ACCT,
    created_at: new Date(T0 - 60_000).toISOString(),
    expires_at: null,
    settle_tries: 1,
    status: "open",
    voucher: "voucher_200",
    livemode: false,
  };
  const stripe: StripeCall = () => Promise.resolve({ metadata: { purchase_id: PURCHASE }, payment_status: "paid", payment_intent: "pi_7728" });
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
  assertEquals(intentTruth("succeeded").payment, "charged");
  assertEquals(intentTruth("canceled"), { payment: "not_charged", can_finish: false, status: "failed" });
  for (const waits of ["requires_action", "requires_confirmation", "requires_payment_method"]) {
    assertEquals(intentTruth(waits), { payment: "not_charged", can_finish: true, status: "requires_action" });
  }
  for (const open of ["processing", "requires_capture", "odd", undefined, null, 3]) {
    assertEquals(intentTruth(open), { payment: "unknown", can_finish: false, status: "processing" });
  }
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
