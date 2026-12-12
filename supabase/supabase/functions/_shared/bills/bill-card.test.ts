// MESITA-6653 (money): Pay Bill by card, with a fake Stripe and a fake store.
// One charge per bill version (idempotency keys), no Mesita fee on the
// PaymentIntent, a decline frees the credit, 3-D Secure hands back the
// client_secret and frees nothing, a twin request changes nothing, and the
// switch (pay_cards) keeps it dormant.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { type BillCardArgs, billCardGate, billCardIntentParams, type BillCardStore, leaveBillCard, runBillCard } from "./bill-card.ts";

const BILL = "11111111-1111-4111-8111-111111111111";
const PAY = "22222222-2222-4222-8222-222222222222";
const ARGS: BillCardArgs = {
  billId: BILL,
  consumerId: "33333333-3333-4333-8333-333333333333",
  version: 3,
  tokenHash: "a".repeat(64),
  account: "acct_place",
  customer: "cus_guest",
  platformPm: "pm_guestcard01",
  publishableKey: "pk_test_x",
  placeName: "Probe",
};

type Call = { method: string; path: string; params?: Record<string, unknown>; key?: string; account?: string };

function fakeStripe(answers: (c: Call) => Record<string, unknown>): { stripe: StripeCall; calls: Call[] } {
  const calls: Call[] = [];
  const stripe: StripeCall = (method, path, params, opts) => {
    const c = { method, path, params, key: opts?.idempotencyKey, account: opts?.stripeAccount };
    calls.push(c);
    try {
      return Promise.resolve(answers(c));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

function fakeStore(accept: Record<string, unknown>, opts: { attach?: boolean } = {}) {
  const log: string[] = [];
  const store: BillCardStore = {
    accept: () => {
      log.push("accept");
      return Promise.resolve(accept);
    },
    attachPi: (_p, pi) => {
      log.push(`attach:${pi}`);
      return Promise.resolve(opts.attach ?? true);
    },
    paid: (_p, pi) => {
      log.push(`paid:${pi}`);
      return Promise.resolve("paid");
    },
    failed: (_b, _p, code) => {
      log.push(`failed:${code}`);
      return Promise.resolve({ ok: true, outcome: "reopened", version: 4 });
    },
  };
  return { store, log };
}

const ACCEPTED = {
  ok: true,
  outcome: "accepted",
  status: "charging",
  payment_id: PAY,
  version: 3,
  charge_cents: 33000,
  credit_cents: 22000,
  currency: "mxn",
  stripe_account: "acct_place",
  payment_intent_id: null,
  payment_status: "open",
};

Deno.test("the switch: Off, paused by Mesita, card payments off or no charging account refuse", () => {
  const acct = { stripe_account_id: "acct_place", charges_enabled: true, livemode: false };
  assertEquals((billCardGate({ pay_cards: false, stripe_payments: true, cash_payments: true }, acct, false) as { code: string }).code, "card_off");
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: false, cash_payments: true }, acct, false) as { code: string }).code, "card_off");
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true, admin_pay_off: true }, acct, false) as { code: string }).code, "card_off");
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true }, null, false) as { code: string }).code, "no_account");
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true }, { ...acct, charges_enabled: false }, false) as { code: string }).code, "no_account");
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true }, acct, true) as { code: string }).code, "no_account");
  assertEquals(billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true }, acct, false), { ok: true, account: "acct_place" });
});

Deno.test("MESITA-6660: the owner's Pay Bill Off refuses a card, as pay_bill_accept_card does", () => {
  const acct = { stripe_account_id: "acct_place", charges_enabled: true, livemode: false };
  assertEquals((billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: false }, acct, false) as { code: string }).code, "card_off");
  assertEquals(billCardGate({ pay_cards: true, stripe_payments: true, cash_payments: true }, acct, false), { ok: true, account: "acct_place" });
});

Deno.test("the PaymentIntent carries no Mesita fee and routes to the bill's row", () => {
  const p = billCardIntentParams({ chargeCents: 33000, currency: "mxn", paymentMethod: "pm_x", billId: BILL, paymentId: PAY, consumerId: "c", placeName: null });
  assertEquals(p.amount, 33000);
  assert(!("application_fee_amount" in p), "no application fee: Mesita's fee on a bill is 0");
  assertEquals((p.metadata as Record<string, string>).mesita_kind, "wallet_payment");
  assertEquals((p.metadata as Record<string, string>).payment_id, PAY);
  assertEquals(p.payment_method_types, ["card"]);
});

Deno.test("a card that succeeds: one clone, one PI keyed on bill+version, the bill paid", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_1", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) return { id: "pi_1", status: "succeeded" };
    throw new Error(`unexpected ${c.path}`);
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.status, "closed");
  assertEquals(log, ["accept", "attach:pi_1", "paid:pi_1"]);
  assertEquals(calls.map((c) => c.key), [`billcard-clone:${PAY}`, `billcard-pi:${BILL}:3`, `billcard-confirm:${PAY}`]);
  assert(calls.every((c) => c.account === "acct_place"), "every call on the place's account (a direct charge)");
  assertEquals(calls[1].params?.amount, 33000);
  assert(!("application_fee_amount" in (calls[1].params ?? {})));
});

Deno.test("3-D Secure: the client_secret goes back, nothing is paid or freed", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_2", status: "requires_confirmation" };
    return { id: "pi_2", status: "requires_action", client_secret: "pi_2_secret" };
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.status, "charging");
  assertEquals(r.card, { status: "requires_action", payment_intent_id: "pi_2", client_secret: "pi_2_secret", stripe_account: "acct_place", publishable_key: "pk_test_x" });
  assertEquals(log, ["accept", "attach:pi_2"]);
});

Deno.test("3-D Secure the app cannot show: cancelled first, then the credit is freed", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_3", status: "requires_confirmation" };
    if (c.path.endsWith("/cancel")) return { id: "pi_3", status: "canceled" };
    return { id: "pi_3", status: "requires_action", client_secret: "s" };
  });
  const r = await runBillCard(store, stripe, { ...ARGS, publishableKey: null });
  assert(!r.ok);
  assertEquals(r.code, "card_needs_auth");
  assert(calls.some((c) => c.path === "payment_intents/pi_3/cancel"));
  assertEquals(log.at(-1), "failed:needs_auth_unavailable");
});

Deno.test("a decline: cancelled, the credit freed, the bill back at a new version", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_4", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
    if (c.path.endsWith("/cancel")) return { id: "pi_4", status: "canceled" };
    return { id: "pi_4", status: "requires_payment_method", last_payment_error: { decline_code: "insufficient_funds" } };
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(!r.ok);
  assertEquals(r.code, "card_declined");
  assertEquals(r.detail?.version, 4);
  assertEquals(r.detail?.decline_code, "insufficient_funds");
  assertEquals(log, ["accept", "attach:pi_4", "failed:card_declined:insufficient_funds"]);
  assert(calls.some((c) => c.path === "payment_intents/pi_4/cancel"), "the PI is cancelled before the row fails");
});

Deno.test("the same Pay again: the stored PI is read, never a second one", async () => {
  const { store, log } = fakeStore({ ...ACCEPTED, outcome: "replayed", payment_intent_id: "pi_5" });
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_5", status: "processing" }));
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.outcome, "replayed");
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_5"]);
  assertEquals(log, ["accept"]);
});

Deno.test("a twin request still talking to Stripe: in progress, nothing freed", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    throw new StripeError(c.path, "idempotency_error", "idempotency_key_in_use", 409, "in use");
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(!r.ok);
  assertEquals(r.code, "in_progress");
  assertEquals(log, ["accept"]);
});

Deno.test("a PI the row cannot name is cancelled and never confirmed", async () => {
  const { store, log } = fakeStore(ACCEPTED, { attach: false });
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_6", status: "requires_confirmation" };
    return { id: "pi_6", status: "canceled" };
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(!r.ok);
  assert(!calls.some((c) => c.path.endsWith("/confirm")), "never confirmed");
  assert(calls.some((c) => c.path === "payment_intents/pi_6/cancel"));
  assertEquals(log.at(-1), "failed:pi_write");
});

Deno.test("a refused accept (under Stripe's MX$10) calls Stripe never", async () => {
  const { store } = fakeStore({ ok: false, code: "card_minimum", min_cents: 1000, charge_cents: 800 });
  const { stripe, calls } = fakeStripe(() => ({}));
  const r = await runBillCard(store, stripe, ARGS);
  assert(!r.ok);
  assertEquals(r.code, "card_minimum");
  assertEquals(calls.length, 0);
});

Deno.test("MESITA-6660: a card_error from confirm with the PI still processing frees nothing", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_7", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "card_declined", 402, "declined");
    if (c.method === "GET") return { id: "pi_7", status: "processing" };
    throw new Error(`unexpected ${c.path}`);
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.status, "charging");
  assertEquals(r.card, { status: "processing", payment_intent_id: "pi_7" });
  assertEquals(log, ["accept", "attach:pi_7"], "the row is not failed: the bill stays charging");
  assert(!calls.some((c) => c.path.endsWith("/cancel")), "never cancelled");
});

Deno.test("MESITA-6660: a card_error from confirm with the PI asking for 3-D Secure hands back the client_secret", async () => {
  const { store, log } = fakeStore(ACCEPTED);
  const { stripe, calls } = fakeStripe((c) => {
    if (c.path === "payment_methods") return { id: "pm_cloned" };
    if (c.path === "payment_intents") return { id: "pi_8", status: "requires_confirmation" };
    if (c.path.endsWith("/confirm")) throw new StripeError(c.path, "card_error", "authentication_required", 402, "auth");
    if (c.method === "GET") return { id: "pi_8", status: "requires_action", client_secret: "pi_8_secret" };
    throw new Error(`unexpected ${c.path}`);
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.card, { status: "requires_action", payment_intent_id: "pi_8", client_secret: "pi_8_secret", stripe_account: "acct_place", publishable_key: "pk_test_x" });
  assertEquals(log, ["accept", "attach:pi_8"]);
  assert(!calls.some((c) => c.path.endsWith("/cancel")), "never cancelled");
});

Deno.test("MESITA-6660: a replay that finds the PI never confirmed confirms it under the row's one key", async () => {
  const { store, log } = fakeStore({ ...ACCEPTED, outcome: "replayed", payment_intent_id: "pi_9" });
  const { stripe, calls } = fakeStripe((c) => {
    if (c.method === "GET") return { id: "pi_9", status: "requires_confirmation", client_secret: "pi_9_secret" };
    if (c.path.endsWith("/confirm")) return { id: "pi_9", status: "succeeded" };
    throw new Error(`unexpected ${c.path}`);
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(r.ok);
  assertEquals(r.status, "closed");
  assertEquals(calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_9", "POST payment_intents/pi_9/confirm"]);
  assertEquals(calls[1].key, `billcard-confirm:${PAY}`, "the same key the first request used: one confirm at Stripe");
  assertEquals(log, ["accept", "paid:pi_9"]);
});

Deno.test("MESITA-6660: a PI still unconfirmed after a confirm never hands out a client_secret", async () => {
  const { store, log } = fakeStore({ ...ACCEPTED, outcome: "replayed", payment_intent_id: "pi_10" });
  const { stripe, calls } = fakeStripe((c) => {
    if (c.method === "GET") return { id: "pi_10", status: "requires_confirmation", client_secret: "s" };
    if (c.path.endsWith("/confirm")) return { id: "pi_10", status: "requires_confirmation", client_secret: "s" };
    throw new Error(`unexpected ${c.path}`);
  });
  const r = await runBillCard(store, stripe, ARGS);
  assert(!r.ok);
  assertEquals(r.code, "confirming");
  assertEquals(calls.filter((c) => c.path.endsWith("/confirm")).length, 1, "confirmed once, never in a loop");
  assertEquals(log, ["accept"]);
});

// MESITA-6799: the guest leaves the bank's check to pay another way. The bill
// is free only once Stripe says canceled; a charge that won the race is paid.
const CHARGING = { id: BILL, status: "accepted", tender: "card", charging_at: "2026-12-12T12:00:00Z" } as never;
const NOW = Date.parse("2026-12-12T12:00:30Z");
const moneyRpcs = (fake: ReturnType<typeof fakeAdmin>) => fake.rpcs.map((r) => r.name).filter((n) => n.startsWith("wallet_"));
function openRow(over: Record<string, unknown> = {}) {
  return fakeAdmin({
    table: (op) =>
      op.table === "wallet_payments"
        ? { data: { id: PAY, status: "open", stripe_payment_intent_id: "pi_1", stripe_account_id: "acct_place", created_at: "2026-12-12T12:00:00Z", expires_at: null, ...over } }
        : { data: null },
    rpc: (name) => ({ data: { ok: true, outcome: name === "wallet_settle_payment" ? "paid" : "released" } }),
  });
}
const pi = (status: string) => ({ id: "pi_1", status, metadata: { payment_id: PAY } });

Deno.test("MESITA-6799: leaving the bank's check cancels at Stripe first, then frees the bill at once", async () => {
  const fake = openRow();
  const { stripe, calls } = fakeStripe((c) => c.method === "GET" ? pi("requires_action") : pi("canceled"));
  assertEquals(await leaveBillCard(fake.client, stripe, CHARGING, NOW), "released");
  assertEquals(calls.map((c) => [c.method, c.path, c.account]), [["GET", "payment_intents/pi_1", "acct_place"], ["POST", "payment_intents/pi_1/cancel", "acct_place"]]);
  assertEquals(moneyRpcs(fake), ["wallet_release_payment"]);
});

Deno.test("MESITA-6799: the bank said yes before the cancel: paid, never freed", async () => {
  const fake = openRow();
  let reads = 0;
  const { stripe } = fakeStripe((c) => {
    if (c.method === "GET") return pi(reads++ === 0 ? "requires_action" : "succeeded");
    throw new StripeError("cancel", "invalid_request_error", "payment_intent_unexpected_state", 400, "already succeeded");
  });
  assertEquals(await leaveBillCard(fake.client, stripe, CHARGING, NOW), "paid");
  assertEquals(moneyRpcs(fake), ["wallet_settle_payment"]);
});

Deno.test("MESITA-6799: a charge Stripe is working on is neither cancelled nor freed", async () => {
  for (const status of ["processing", "requires_confirmation"]) {
    const fake = openRow();
    const { stripe, calls } = fakeStripe(() => pi(status));
    assertEquals(await leaveBillCard(fake.client, stripe, CHARGING, NOW), "confirming");
    assertEquals(calls.length, 1);
    assertEquals(moneyRpcs(fake), []);
  }
});

Deno.test("MESITA-6799: Stripe unreachable on the cancel frees nothing", async () => {
  const fake = openRow();
  const { stripe } = fakeStripe((c) => {
    if (c.method === "GET") return pi("requires_action");
    throw new TypeError("network");
  });
  let threw = false;
  try {
    await leaveBillCard(fake.client, stripe, CHARGING, NOW);
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(moneyRpcs(fake), []);
});

Deno.test("MESITA-6799: a bill no card is charging, or a row with no PaymentIntent, calls Stripe never", async () => {
  const { stripe, calls } = fakeStripe(() => pi("requires_action"));
  assertEquals(await leaveBillCard(openRow().client, stripe, { id: BILL, status: "sent", tender: null, charging_at: null } as never, NOW), "already");
  assertEquals(await leaveBillCard(openRow({ stripe_payment_intent_id: null }).client, stripe, CHARGING, NOW), "confirming");
  assertEquals(calls, []);
});
