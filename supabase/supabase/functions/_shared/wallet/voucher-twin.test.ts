// MESITA-5848 (money): one open purchase per guest, place and voucher. A tap
// with a NEW request_id (a page reload or an app restart forgot the old one)
// while the guest's purchase of the same vouchers is still being paid or under
// review is answered that purchase by wallet_open_purchase (code duplicate,
// its purchase_id, twin). The door resumes it: no second row, no second
// PaymentIntent, and the answer says `earlier`. The database half (the twin
// check under the place's lock, and two taps at once) is
// tests/database/wallet_open_twin.test.sql.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AccountRow } from "../business/payments.ts";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { openVoucherCard } from "./voucher-card.ts";
import { chargedCardOf } from "./voucher-card-gates.ts";

const PLACE = "00000000-0000-4000-8000-0000000a5848";
const GUEST = "00000000-0000-4000-8000-0000000b5848";
const NEW_REQUEST = "00000000-0000-4000-8000-0000000c5848";
const TWIN = "00000000-0000-4000-8000-0000000d5848";
const NOW = Date.parse("2026-12-04T20:00:00Z");

const ACCOUNT: AccountRow = {
  place_id: PLACE,
  stripe_account_id: "acct_place",
  livemode: false,
  account_country: "MX",
  charges_enabled: true,
  details_submitted: true,
  payouts_enabled: true,
  requirements_due: [],
  disabled_reason: null,
};

/** What openPurchaseRow reads before its one locked call, and that call's
 *  answer. Any other table, a bare insert or another RPC fails the test. */
function fakeAdmin(open: Record<string, unknown>) {
  const opens: Array<Record<string, unknown>> = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "place_credit_limit_info") return Promise.resolve({ data: { limit_cents: 100_000_00, fee_bps: 500 }, error: null });
      if (name === "place_standard_outstanding") return Promise.resolve({ data: 0, error: null });
      assertEquals(name, "wallet_open_purchase");
      opens.push(args);
      return Promise.resolve({ data: open, error: null });
    },
    from: (table: string) => {
      assert(table === "place_cashback_settings" || table === "cashback_defaults", `unexpected table ${table}`);
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, opens };
}

function twinRow(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: TWIN,
    status: "open",
    consumer_id: GUEST,
    place_id: PLACE,
    voucher: "voucher_5000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_twin",
    created_at: new Date(NOW - 120_000).toISOString(),
    basket_lead_id: null,
    pay_source: "card",
    paid_at: null,
    ...over,
  };
}

/** The twin's rows; every write is logged (there should be none). */
function fakeStore(twin: PurchaseCardRow) {
  const log: string[] = [];
  const store: PurchaseStore = {
    read: (id) => Promise.resolve(id === twin.id ? { ...twin } : null),
    followers: () => Promise.resolve([]),
    openPi: (id, pi) => {
      log.push(`openPi:${id}:${pi}`);
      return Promise.resolve(false);
    },
    release: (id, code) => {
      log.push(`release:${id}:${code}`);
      return Promise.resolve();
    },
    credit: (id, pi) => {
      log.push(`credit:${id}:${pi}`);
      return Promise.resolve("credited");
    },
  };
  return { store, log };
}

function fakeStripe(answer: (method: string, path: string) => Record<string, unknown>) {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve(answer(method, path));
  };
  return { stripe, calls };
}

const tap = (admin: SupabaseClient, stripe: StripeCall, store: PurchaseStore, source: "card" | "express" = "card") =>
  openVoucherCard(admin, stripe, {
    consumerId: GUEST,
    place: { id: PLACE, name: "Strana", state: "active", currency: "MXN" },
    account: ACCOUNT,
    voucher: "voucher_5000",
    currency: "mxn",
    requestId: NEW_REQUEST,
    livemode: false,
    source: source === "card" ? { kind: "card", customer: "cus_guest", platformPm: "pm_platform123" } : { kind: "express" },
    publishableKey: "pk_test_abc",
    nowMs: NOW,
    store,
  });

const TWIN_ANSWER = { ok: false, code: "duplicate", purchase_id: TWIN, twin: true };

Deno.test("a new request_id while the same voucher is at the bank check resumes that purchase: no clone, no PaymentIntent, no confirm", async () => {
  const { admin, opens } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow());
  const { stripe, calls } = fakeStripe(() => ({ id: "pi_twin", status: "requires_action", client_secret: "pi_twin_secret" }));
  const res = await tap(admin, stripe, s.store);
  assertEquals(opens.length, 1, "one locked call; it wrote nothing");
  assert(res.ok && "card" in res);
  assertEquals(res.purchase_id, TWIN);
  assertEquals(res.earlier, true);
  assertEquals(res.resumed, true);
  assertEquals(res.card.status, "requires_action");
  // Only reads of the twin's PaymentIntent (its step, then its card,
  // MESITA-5906): never a POST.
  assertEquals(calls, ["GET payment_intents/pi_twin", "GET payment_intents/pi_twin"]);
  assertEquals(s.log, []);
});

Deno.test("a new request_id while the purchase is under review and never paid answers processing; nothing charged, credited or released", async () => {
  const { admin } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow({ status: "needs_review", paid_at: null }));
  const { stripe, calls } = fakeStripe(() => {
    throw new Error("Stripe is down");
  });
  const res = await tap(admin, stripe, s.store);
  assert(res.ok && "card" in res);
  assertEquals(res.card, { status: "processing", payment_intent_id: "pi_twin" });
  assertEquals(res.earlier, true);
  // MESITA-5906: the one call is the read of the card it charges; a failed
  // read names no card and changes nothing else.
  assertEquals(calls, ["GET payment_intents/pi_twin"]);
  assertEquals(res.charged_card, undefined);
  assertEquals(s.log, []);
});

Deno.test("a twin still opening with no PaymentIntent is charged by this tap: its answer is not `earlier`", async () => {
  const { admin } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow({ status: "opening", stripe_payment_intent_id: null }));
  s.store.openPi = (id, pi) => {
    s.log.push(`openPi:${id}:${pi}`);
    return Promise.resolve(true);
  };
  const { stripe, calls } = fakeStripe((_m, path) =>
    path === "payment_methods" ? { id: "pm_clone" } : { id: "pi_new", status: "succeeded", client_secret: "pi_new_secret" }
  );
  const res = await tap(admin, stripe, s.store);
  assert(calls.includes("POST payment_intents"), `this tap creates the PaymentIntent: ${calls.join(", ")}`);
  assert(res.ok, JSON.stringify(res));
  assertEquals(res.purchase_id, TWIN);
  assertEquals(res.earlier, undefined);
  // MESITA-7791: still a twin's row under another request_id, so the answer
  // says `resumed` and the phone never offers to finish it by this tap's id.
  assertEquals(res.resumed, true);
});

Deno.test("MESITA-7791: a purchase this tap opened itself is not `resumed`, by card or by wallet", async () => {
  for (const source of ["card", "express"] as const) {
    const { admin } = fakeAdmin({ ok: true, purchase_id: TWIN });
    const s = fakeStore(twinRow({ status: "opening", stripe_payment_intent_id: null, pay_source: source }));
    s.store.openPi = () => Promise.resolve(true);
    const { stripe } = fakeStripe((_m, path) =>
      path === "payment_methods" ? { id: "pm_clone" } : { id: "pi_new", status: "requires_action", client_secret: "pi_new_secret", amount: 100000 }
    );
    const res = await tap(admin, stripe, s.store, source);
    assert(res.ok, JSON.stringify(res));
    assertEquals(res.resumed, undefined);
    assertEquals(res.earlier, undefined);
  }
});

Deno.test("MESITA-7791: a wallet twin still opening with no PaymentIntent answers `resumed` too", async () => {
  const { admin } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow({ status: "opening", stripe_payment_intent_id: null, pay_source: "express" }));
  s.store.openPi = () => Promise.resolve(true);
  const { stripe } = fakeStripe(() => ({ id: "pi_new", status: "requires_payment_method", client_secret: "pi_new_secret", amount: 100000 }));
  const res = await tap(admin, stripe, s.store, "express");
  assert(res.ok && "express" in res, JSON.stringify(res));
  assertEquals(res.resumed, true);
  assertEquals(res.earlier, undefined);
});

Deno.test("an open purchase paid another way (express) is not this card tap's to continue: in_progress, nothing written", async () => {
  const { admin } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow({ pay_source: "express" }));
  const { stripe, calls } = fakeStripe(() => {
    throw new Error("no Stripe call");
  });
  const res = await tap(admin, stripe, s.store);
  assertEquals(res.ok === false && [res.status, res.code], [409, "in_progress"]);
  assertEquals(calls, []);
  assertEquals(s.log, []);
});

Deno.test("a twin the database named that is not this guest's at this place is never resumed", async () => {
  for (const over of [{ consumer_id: "someone-else" }, { place_id: "another-place" }, { stripe_checkout_session_id: "cs_old" }]) {
    const { admin } = fakeAdmin(TWIN_ANSWER);
    const s = fakeStore(twinRow(over));
    const { stripe, calls } = fakeStripe(() => {
      throw new Error("no Stripe call");
    });
    const res = await tap(admin, stripe, s.store);
    assertEquals(res.ok === false && res.code, "in_progress");
    assertEquals(calls, []);
  }
});

Deno.test("the guest's own request_id again is no twin: no `earlier` on its answer", async () => {
  // duplicate without purchase_id: the request_id's own row (readRequestRow)
  // is not found here, so the buy answers in_progress, as before.
  const { admin } = fakeAdmin({ ok: false, code: "duplicate" });
  const withRequestRead = {
    ...admin,
    rpc: admin.rpc,
    from: (table: string) => {
      if (table !== "wallet_purchases") return admin.from(table);
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
      return chain;
    },
  } as unknown as SupabaseClient;
  const s = fakeStore(twinRow());
  const { stripe, calls } = fakeStripe(() => ({}));
  const res = await tap(withRequestRead, stripe, s.store);
  assertEquals(res.ok === false && res.code, "in_progress");
  assertEquals(calls, []);
});

// MESITA-5906: a twin opened with one card and resumed by a tap with another
// is charged on the first; the answer names that card.
Deno.test("a resumed twin names the card it charges, not the card this tap chose", async () => {
  const { admin } = fakeAdmin(TWIN_ANSWER);
  const s = fakeStore(twinRow());
  const { stripe } = fakeStripe(() => ({
    id: "pi_twin",
    status: "requires_action",
    client_secret: "pi_twin_secret",
    payment_method: { id: "pm_clone", card: { brand: "visa", last4: "4242" } },
  }));
  const res = await tap(admin, stripe, s.store);
  assert(res.ok && "card" in res);
  assertEquals(res.earlier, true);
  assertEquals(res.charged_card, { brand: "visa", last4: "4242" });
  assertEquals(s.log, []);
});

Deno.test("chargedCardOf: an expanded card's brand and last four; anything else names none", () => {
  assertEquals(chargedCardOf({ payment_method: { card: { brand: "mastercard", last4: "0005" } } }), { brand: "mastercard", last4: "0005" });
  assertEquals(chargedCardOf({ payment_method: "pm_x" }), null);
  assertEquals(chargedCardOf({ payment_method: { card: { brand: "visa", last4: "42" } } }), null);
  assertEquals(chargedCardOf(null), null);
});
