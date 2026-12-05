// MESITA-5659 (money): the pay window saved in Admin › Offers is the time a
// guest has to pay for a voucher. The window is read when the purchase opens
// and kept on its rows (wallet_purchases.pay_window_minutes); every settle
// path reads the ROW, never the configuration, so:
//   · a purchase opened after a save expires after that many minutes;
//   · a purchase opened before the save keeps the window it started with,
//     whichever way the number moved;
//   · a row with no stored window (opened before the key was read) keeps ten;
//   · two settlers at once past the window cancel one PaymentIntent under
//     one key and never credit; a payment that lands at the last second is
//     credited, never failed.
// The hold on the place's room (wallet_place_outstanding) is pinned in
// tests/database/wallet_pay_window.test.sql.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  PURCHASE_PAY_WINDOW_MIN_MS,
  PURCHASE_PI_TTL_MS,
  type PurchaseCardRow,
  purchasePayWindowMs,
  type PurchaseStore,
  settlePurchaseByPaymentIntent,
} from "./purchase-pi.ts";
import { runVoucherCard } from "./voucher-card.ts";
import { guestPayWindowFrom, moneyConfigFrom } from "./money-config.ts";
import { PAY_WINDOW_MINUTES } from "../admin/config-section-money.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

type Call = { method: string; path: string; opts?: Record<string, unknown> };

const PURCHASE = "56590000-0000-4000-8000-000000005659";
const NOW = Date.parse("2026-12-04T20:00:00Z");
const MIN = 60_000;

function row(over: Partial<PurchaseCardRow> = {}): PurchaseCardRow {
  return {
    id: PURCHASE,
    status: "open",
    consumer_id: "c",
    place_id: "p",
    voucher: "voucher_1000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_w",
    created_at: new Date(NOW).toISOString(),
    ...over,
  };
}

function fakeStore(initial: PurchaseCardRow | null) {
  let current = initial ? { ...initial } : null;
  const log: string[] = [];
  let reads = 0;
  const store: PurchaseStore = {
    read: () => {
      reads += 1;
      return Promise.resolve(current ? { ...current } : null);
    },
    followers: () => Promise.resolve([]),
    openPi: () => Promise.resolve(true),
    release: (_id, code) => {
      // The guarded update of purchases.ts: only an opening/open row fails.
      if (current && (current.status === "opening" || current.status === "open")) {
        current = { ...current, status: "failed" };
        log.push(`release:${code}`);
      }
      return Promise.resolve();
    },
    credit: (_id, pi) => {
      const already = current?.status === "paid";
      if (current) current = { ...current, status: "paid", stripe_payment_intent_id: pi };
      log.push(already ? "credit:again" : "credit:once");
      return Promise.resolve(already ? "already_paid" : "credited");
    },
  };
  return { store, log, reads: () => reads, now: () => current };
}

function fakeStripe(answer: (c: Call) => Record<string, unknown>) {
  const calls: Call[] = [];
  const stripe: StripeCall = (method, path, _params, opts) => {
    const c = { method, path, opts: opts as Record<string, unknown> | undefined };
    calls.push(c);
    try {
      return Promise.resolve(answer(c));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { stripe, calls };
}

/** A PaymentIntent the guest left at the bank's check; a cancel cancels it. */
const unfinished = () => fakeStripe((c) => ({ id: "pi_w", status: c.path.endsWith("/cancel") ? "canceled" : "requires_action" }));

/** What the cron and the Wallet read hand the settle: no window, so it reads the row. */
const settleArgs = (ageMs: number) => ({
  id: PURCHASE,
  stripe_account_id: "acct_place",
  stripe_payment_intent_id: "pi_w",
  available_at: null,
  bonus_available_at: null,
  created_at: new Date(NOW - ageMs).toISOString(),
});

Deno.test("the window of a row: its stored minutes, 5 to 120; none stored or a bad value reads the ten minutes rows had before", () => {
  assertEquals(purchasePayWindowMs(5), 5 * MIN);
  assertEquals(purchasePayWindowMs(30), 30 * MIN);
  assertEquals(purchasePayWindowMs(120), 120 * MIN);
  for (const bad of [null, undefined, 0, 4, 121, 7.5, "30", NaN]) assertEquals(purchasePayWindowMs(bad), PURCHASE_PI_TTL_MS);
  assertEquals(PURCHASE_PI_TTL_MS, 10 * MIN);
});

Deno.test("the row's range is the key's: every value the admin console can save is a window the settle honours, and the shortest is the no-read floor", () => {
  assertEquals(PURCHASE_PAY_WINDOW_MIN_MS, PAY_WINDOW_MINUTES.min * MIN);
  for (const m of [PAY_WINDOW_MINUTES.min, 30, PAY_WINDOW_MINUTES.max]) {
    assertEquals(purchasePayWindowMs(guestPayWindowFrom(m)), m * MIN);
    assertEquals(purchasePayWindowMs(moneyConfigFrom({ guest_pay_window_minutes: m }).guest_pay_window_minutes), m * MIN);
  }
  // Outside the key's range the reader answers its default, which is a window too.
  assertEquals(purchasePayWindowMs(guestPayWindowFrom(PAY_WINDOW_MINUTES.max + 1)), guestPayWindowFrom(undefined) * MIN);
});

Deno.test("a purchase opened after a save of 30 minutes: still payable at 29, cancelled FIRST and released past 30", async () => {
  const inside = fakeStore(row({ pay_window_minutes: 30 }));
  const waiting = unfinished();
  assertEquals(await settlePurchaseByPaymentIntent(inside.store, waiting.stripe, settleArgs(29 * MIN), NOW), "pending");
  assertEquals(waiting.calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_w"]);
  assertEquals(inside.log, []);
  assertEquals(inside.now()?.status, "open");

  const past = fakeStore(row({ pay_window_minutes: 30 }));
  const cancels = unfinished();
  assertEquals(await settlePurchaseByPaymentIntent(past.store, cancels.stripe, settleArgs(30 * MIN), NOW), "expired");
  assertEquals(cancels.calls.map((c) => `${c.method} ${c.path}`), ["GET payment_intents/pi_w", "POST payment_intents/pi_w/cancel"]);
  assertEquals(past.log, ["release:pi_canceled"]);
});

Deno.test("a purchase opened before the save keeps the window it started with: a longer save does not extend it, a shorter one does not cut it", async () => {
  // Opened with ten (or before the key was read: none stored); the admin then saves 30.
  for (const stored of [10, null, undefined]) {
    const s = fakeStore(row({ pay_window_minutes: stored }));
    const st = unfinished();
    assertEquals(await settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(9 * MIN), NOW), "pending");
    assertEquals(await settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(11 * MIN), NOW), "expired");
    assertEquals(s.log, ["release:pi_canceled"]);
  }
  // Opened with 30; the admin then saves 5: the payment already started keeps its 30.
  const kept = fakeStore(row({ pay_window_minutes: 30 }));
  const st = unfinished();
  assertEquals(await settlePurchaseByPaymentIntent(kept.store, st.stripe, settleArgs(11 * MIN), NOW), "pending");
  assert(st.calls.every((c) => !c.path.endsWith("/cancel")));
  assertEquals(kept.log, []);
});

Deno.test("a caller that already holds the row's window is not read again; one inside the shortest window needs no read at all", async () => {
  const s = fakeStore(row({ pay_window_minutes: 30 }));
  const st = unfinished();
  assertEquals(await settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(4 * MIN), NOW), "pending");
  assertEquals(s.reads(), 0);
  assertEquals(await settlePurchaseByPaymentIntent(s.store, st.stripe, { ...settleArgs(20 * MIN), pay_window_minutes: 30 }, NOW), "pending");
  assertEquals(s.reads(), 0);
  assertEquals(await settlePurchaseByPaymentIntent(s.store, st.stripe, { ...settleArgs(20 * MIN), pay_window_minutes: null }, NOW), "expired");
  assertEquals(s.reads(), 0);
});

Deno.test("a row that cannot be read is never cancelled by a guessed window: pending, read again next time", async () => {
  const gone = fakeStore(null);
  const st = unfinished();
  assertEquals(await settlePurchaseByPaymentIntent(gone.store, st.stripe, settleArgs(200 * MIN), NOW), "pending");
  assert(st.calls.every((c) => !c.path.endsWith("/cancel")));
  assertEquals(gone.log, []);
});

Deno.test("the race at the end of the window: two settlers at once cancel under one key, release once, credit nothing", async () => {
  const s = fakeStore(row({ pay_window_minutes: 5 }));
  const st = unfinished();
  const both = await Promise.all([
    settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(6 * MIN), NOW),
    settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(6 * MIN), NOW),
  ]);
  assertEquals(both, ["expired", "expired"]);
  const cancelKeys = st.calls.filter((c) => c.path.endsWith("/cancel")).map((c) => c.opts?.idempotencyKey);
  assertEquals(cancelKeys, [`vouchercard-cancel:${PURCHASE}:pi_w`, `vouchercard-cancel:${PURCHASE}:pi_w`]);
  assertEquals(s.log, ["release:pi_canceled"]);
  assertEquals(s.now()?.status, "failed");
});

Deno.test("the race at the end of the window: a payment that lands as the window closes is credited once, never failed", async () => {
  const s = fakeStore(row({ pay_window_minutes: 5 }));
  let paid = false;
  const st = fakeStripe((c) => {
    if (c.path.endsWith("/cancel")) {
      // The guest's bank answered between the read and the cancel.
      paid = true;
      throw new StripeError(c.path, "invalid_request_error", "payment_intent_unexpected_state", 400, "succeeded");
    }
    return { id: "pi_w", status: paid ? "succeeded" : "requires_action" };
  });
  const both = await Promise.all([
    settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(6 * MIN), NOW),
    settlePurchaseByPaymentIntent(s.store, st.stripe, settleArgs(6 * MIN), NOW),
  ]);
  assertEquals([...both].sort(), ["already_paid", "credited"]);
  assertEquals(s.log, ["credit:once", "credit:again"]);
  assertEquals(s.now()?.status, "paid");
});

// ── Express pay: the guest's own re-call reads the same clock ──────────────

const EXPRESS_ARGS = {
  purchaseId: PURCHASE,
  currency: "mxn",
  placeId: "p",
  placeName: "Cuerno",
  consumerId: "c",
  voucher: "voucher_1000" as const,
  publishableKey: "pk_test_abc",
  nowMs: NOW,
};

Deno.test("express: a purchase opened with 30 minutes still takes a payment at 29 and answers closed at 30; one with no stored window closes at ten", async () => {
  const sheet = () => fakeStripe(() => ({ id: "pi_w", status: "requires_payment_method", client_secret: "pi_w_secret", amount: 100000 }));

  const s = fakeStore(row({ pay_source: "express", pay_with: "express", pay_window_minutes: 30 }));
  const open = sheet();
  const still = await runVoucherCard(s.store, open.stripe, { ...EXPRESS_ARGS, nowMs: NOW + 29 * MIN });
  assert(still.ok && "express" in still && still.express.status === "requires_payment_method");
  assertEquals(still.express.client_secret, "pi_w_secret");

  const late = await runVoucherCard(s.store, open.stripe, { ...EXPRESS_ARGS, nowMs: NOW + 30 * MIN });
  assert(!late.ok);
  assertEquals(late.code, "closed");
  // Closing is the cron's cancel-then-release, never this read's.
  assert(open.calls.every((c) => !c.path.endsWith("/cancel")));
  assertEquals(s.log, []);

  const old = fakeStore(row({ pay_source: "express", pay_with: "express" }));
  const oldSheet = sheet();
  const nine = await runVoucherCard(old.store, oldSheet.stripe, { ...EXPRESS_ARGS, nowMs: NOW + 9 * MIN });
  assert(nine.ok);
  const ten = await runVoucherCard(old.store, oldSheet.stripe, { ...EXPRESS_ARGS, nowMs: NOW + 10 * MIN });
  assert(!ten.ok);
  assertEquals(ten.code, "closed");
});
