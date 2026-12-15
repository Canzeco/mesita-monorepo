// MESITA-5647 (money): a voucher purchase started before Mesita switched the
// place's vouchers off (place_settings.admin_vouchers_off, MESITA-5557).
//
// The decision (Linear, MESITA-5647): it completes. The guest has started
// paying, and the owner's own switch behaves the same; moneyState gates
// selling, never settling. So:
//
//   · a NEW buy is refused once the switch is set (the offer sells nothing);
//   · the SAME tap again (the replay in voucher-buy.ts) runs no gate: it reads
//     where the purchase's PaymentIntent stands and credits it once;
//   · the settle path (webhook, cron) credits by the PaymentIntent the same
//     way, and the two at once credit once.
//
// The replay is pinned twice: by behaviour (runVoucherCard and the settle
// take no settings at all, so no switch can stop them) and by source (the
// replay block of buyVoucher returns before the offer is read).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AccountRow } from "../business/payments.ts";
import type { PaymentSettings } from "../business/payments-settings.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type PurchaseCardRow, type PurchaseStore, settlePurchaseByPaymentIntent } from "./purchase-pi.ts";
import { runVoucherCard } from "./voucher-card.ts";
import { offerFrom } from "./vouchers.ts";
import { buyRefusal } from "./voucher-open.ts";

const PLACE = "00000000-0000-4000-8000-0000000a5647";
const PURCHASE = "00000000-0000-4000-8000-0000000d5647";
const NOW = Date.parse("2026-12-04T20:00:00Z");

const OWNER_ON: PaymentSettings = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: false,
  cash_payments: true,
  voucher_welcome: true,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
  bids: true,
};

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

const offerInput = (settings: PaymentSettings) => ({ settings, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null, welcomeUsed: false });

/** The purchase as it stood when Mesita set the switch: opened, its
 *  PaymentIntent stored, the guest in the bank's check. */
function inFlight(): PurchaseCardRow {
  return {
    id: PURCHASE,
    status: "open",
    consumer_id: "c",
    place_id: PLACE,
    voucher: "voucher_1000",
    amount_cents: 100000,
    bonus_cents: 15000,
    stripe_account_id: "acct_place",
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: "pi_flight",
    created_at: new Date(NOW - 60_000).toISOString(),
  };
}

/** One row; `credited` counts the times the ledger was really credited. */
function fakeStore(initial: PurchaseCardRow) {
  let row = { ...initial };
  const seen = { credited: 0, released: 0 };
  const store: PurchaseStore = {
    read: (id) => Promise.resolve(id === row.id ? { ...row } : null),
    followers: () => Promise.resolve([]),
    openPi: () => Promise.resolve(true),
    release: () => {
      seen.released++;
      return Promise.resolve();
    },
    credit: (_id, pi) => {
      const already = row.status === "paid";
      row = { ...row, status: "paid", stripe_payment_intent_id: pi };
      if (!already) seen.credited++;
      return Promise.resolve(already ? "already_paid" : "credited");
    },
  };
  return { store, seen, now: () => row };
}

function paidStripe() {
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({ id: "pi_flight", status: "succeeded", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } });
  };
  return { stripe, calls };
}

const ARGS = {
  purchaseId: PURCHASE,
  customer: "cus_guest",
  platformPm: "pm_platform5647",
  currency: "mxn",
  placeId: PLACE,
  placeName: "Cuerno",
  consumerId: "c",
  voucher: "voucher_1000" as const,
  publishableKey: "pk_test_abc",
  nowMs: NOW,
};

const SETTLE = {
  id: PURCHASE,
  stripe_account_id: "acct_place",
  stripe_payment_intent_id: "pi_flight",
  created_at: new Date(NOW - 60_000).toISOString(),
  available_at: null,
  bonus_available_at: null,
};

Deno.test("Mesita's vouchers switch: a new buy is refused, whatever the owner's switches say; clearing it sells again", () => {
  assertEquals(buyRefusal(offerFrom(offerInput(OWNER_ON)), "voucher_5000", ACCOUNT), null);
  const stopped = offerFrom(offerInput({ ...OWNER_ON, admin_vouchers_off: true }));
  assertEquals(stopped.sell, []);
  for (const k of ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const) {
    const refusal = buyRefusal(stopped, k, ACCOUNT);
    assertEquals([refusal?.status, refusal?.code], [409, "not_available"]);
  }
  assertEquals(buyRefusal(offerFrom(offerInput({ ...OWNER_ON, admin_vouchers_off: false })), "voucher_5000", ACCOUNT), null);
});

Deno.test("a purchase in flight when Mesita set the switch completes: the same tap again credits it once, with no second charge", async () => {
  const s = fakeStore(inFlight());
  const { stripe, calls } = paidStripe();
  const res = await runVoucherCard(s.store, stripe, ARGS);
  assert(res.ok && "card" in res);
  assertEquals(res.card, { status: "succeeded", payment_intent_id: "pi_flight" });
  // It only read its PaymentIntent: nothing was created or confirmed again.
  assertEquals(calls, ["GET payment_intents/pi_flight"]);
  assertEquals([s.now().status, s.seen.credited, s.seen.released], ["paid", 1, 0]);

  // And once more: answered from the row, no Stripe call, no second credit.
  const again = await runVoucherCard(s.store, stripe, ARGS);
  assert(again.ok && "card" in again);
  assertEquals(again.card.status, "succeeded");
  assertEquals([calls.length, s.seen.credited], [1, 1]);
});

Deno.test("a purchase in flight when Mesita set the switch: the settle path credits it, and the tap and the settle at once credit once", async () => {
  const alone = fakeStore(inFlight());
  assertEquals(await settlePurchaseByPaymentIntent(alone.store, paidStripe().stripe, SETTLE, NOW), "credited");
  assertEquals([alone.now().status, alone.seen.credited], ["paid", 1]);

  const s = fakeStore(inFlight());
  const { stripe } = paidStripe();
  const [tap, settled] = await Promise.all([
    runVoucherCard(s.store, stripe, ARGS),
    settlePurchaseByPaymentIntent(s.store, stripe, SETTLE, NOW),
  ]);
  assert(tap.ok && "card" in tap);
  assertEquals(tap.card.status, "succeeded");
  assert(settled === "credited" || settled === "already_paid", `settle answered ${settled}`);
  assertEquals([s.now().status, s.seen.credited, s.seen.released], ["paid", 1, 0]);
});

Deno.test("source: the replay in buyVoucher answers before the offer and its gates are read", async () => {
  const text = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const replayAt = text.indexOf("await readRequestRow(");
  const offerAt = text.indexOf("voucherOffer(admin");
  const gateAt = text.indexOf("buyRefusal(offer");
  assert(replayAt > 0 && offerAt > 0 && gateAt > 0, "buyVoucher keeps its replay read, its offer read and its gate");
  assert(replayAt < offerAt && offerAt < gateAt, "the replay is read first, then the offer, then the gate");
  const replay = text.slice(replayAt, offerAt);
  // The replay block ends in a return on every path it takes...
  assert(/return json\(\{ ok: true, purchase_id: res\.purchase_id, card: res\.card \}\);\s*\}\s*\}/.test(replay), "the replay returns its own answer");
  // ...and reads no switch on the way.
  for (const word of ["admin_vouchers_off", "readSettings", "moneyState", "buyRefusal", "voucherOffer"]) {
    assertEquals(replay.includes(word), false, `the replay must not read ${word}`);
  }
});
