// Pay Bill by card through Mesita (MESITA-6653), DORMANT behind the place's
// pay_cards switch (Mesita Payments), Off for every place until it turns it on.
//
// The guest's Pay on consumer-bill-answer { action: accept, tender: card,
// card_pm_id }. A card bill is a direct charge on the place's connected
// account, the voucher's machinery (voucher-card.ts): the restaurant is
// merchant of record. Mesita's fee (5% of the card part, never the tip:
// pay_bill_accept_card stores it on the row) is taken AT THE CHARGE as the
// PaymentIntent's application_fee_amount when money_config.collect_fee is on
// (MESITA-6768, fee.ts chargeFeeParams): the row is marked application_fee
// before the create, and a PaymentIntent that disagrees with its row is never
// confirmed (chargeFollowsRows, intentFollowsRows). Off, the charge carries
// none and the place keeps the whole charge.
//
//   1. billCardGate: pay_cards On, the owner's Pay Bill switch
//      (cash_payments) On, Mesita has not paused Pay Bill, Accept Stripe
//      Payments On, and the place's account charges in this universe, the
//      same test pay_bill_accept_card makes (MESITA-6660);
//      the card is on the guest's own platform customer (ownCard);
//   2. pay_bill_accept_card holds the credit on ONE card row and sets
//      charging_at: the ticket reads confirming, so nothing ends it while
//      Stripe works (the guest's ✕, the timer, the silent sweep);
//   3. the card is cloned to the place's account, the PaymentIntent created
//      there UNCONFIRMED and named on the row (only a row that names it can
//      ever be paid by it), then confirmed with use_stripe_sdk;
//   4. succeeded → settlePaidPayment (wallet_settle_payment routes the row to
//      pay_bill_card_paid); requires_action → the client_secret for 3-D
//      Secure; processing → charging; a decline → cancelled, then
//      pay_bill_card_failed: the credit is free and the bill is back at
//      version + 1 (another card, or Pay at the table). A card_error from
//      confirm is stepped on the PI's real status, read again: never a
//      decline for a PI still processing or asking for 3-D Secure. A replay
//      that finds the PI requires_confirmation confirms it (same key).
//
// DOUBLE CHARGE: every Stripe call carries a key named after the bill's
// version or its row (billcard-clone:<payment>, billcard-pi:<bill>:<version>,
// billcard-confirm:<payment>); the same Pay again replays the same row, so
// the same keys reach the same PaymentIntent. A failed card bumps the version,
// so a new try is a new key and a new row. A twin request still talking to
// Stripe (key_in_use, key_mismatch) answers in_progress and changes nothing.
//
// A 3-D Secure the guest leaves is theirs to drop at once (leaveBillCard,
// MESITA-6799), else the settle cron's (settle-payment.ts): ten
// minutes unfinished, the PaymentIntent is cancelled first and the row
// released only once Stripe says canceled. The bill outlives its ten-minute
// clock while it charges; a release past the clock ends it as the timer's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError, stripeErrorCode } from "../integrations/stripe/stripe.ts";
import { toStripeAmount } from "../wallet/money.ts";
import { chargeFeeParams, chargeFollowsRows, FEE_AT_CHARGE, type FeeRow, intentFollowsRows } from "../wallet/fee.ts";
import { inFlight } from "../wallet/voucher-card-gates.ts";
import type { AccountRow } from "../business/payments.ts";
import type { PaymentSettings } from "../business/payments-settings.ts";
import type { CardStep } from "./tab-card.ts";
import { type OpenPayment, type PaymentSettleOutcome, settleByPaymentIntent, settlePaidPayment, settlePayment } from "./settle-payment.ts";
import type { BillRow } from "./pay-bill.ts";
import { attachBillCardIntent, markBillCardFeeAtCharge } from "./pay.ts";

/** Stripe's smallest charge in pesos (MX$10), in hundredths; SQL refuses below it too. */
export const BILL_CARD_MIN_CENTS = 1000;

type BillCardRefusal = { ok: false; status: number; code: string; error: string; detail?: Record<string, unknown> };
type BillCardOk = {
  ok: true;
  outcome: "accepted" | "replayed";
  attempt_id: string;
  /** closed: paid now; charging: Stripe is still working (3-D Secure, processing). */
  status: "closed" | "charging";
  payment_id: string | null;
  card: CardStep | null;
};

function refuse(status: number, code: string, error: string, detail?: Record<string, unknown>): BillCardRefusal {
  return { ok: false, status, code, error, ...(detail ? { detail } : {}) };
}

/** THE SWITCH, read the way moneyState reads `pay` = card: Mesita Payments
 *  On, Accept Stripe Payments On, the owner's Pay Bill (cash_payments) On,
 *  Pay Bill not paused by Mesita, and the place's account charging in this
 *  universe. pay_bill_accept_card refuses card_off on the same switches
 *  (MESITA-6660): Pay Bill Off still lets a bill already open be paid with
 *  credit and at the table, never by card. Pure. */
export function billCardGate(
  settings: Pick<PaymentSettings, "pay_cards" | "stripe_payments" | "cash_payments"> & { admin_pay_off?: boolean },
  account: Pick<AccountRow, "stripe_account_id" | "charges_enabled" | "livemode"> | null,
  livemode: boolean,
): { ok: true; account: string } | BillCardRefusal {
  if (
    settings.pay_cards !== true || settings.stripe_payments === false || settings.cash_payments === false ||
    settings.admin_pay_off === true
  ) {
    return refuse(409, "card_off", "This place takes the bill at the table. Pay there.");
  }
  if (!account || account.charges_enabled !== true || account.livemode !== livemode) {
    return refuse(409, "no_account", "This place can't take cards yet. Pay at the table.");
  }
  return { ok: true, account: account.stripe_account_id };
}

/** What pay_bill_accept_card's refusals tell the guest. */
const ACCEPT_REFUSALS: Record<string, [number, string]> = {
  card_off: [409, "This place takes the bill at the table. Pay there."],
  no_account: [409, "This place can't take cards yet. Pay at the table."],
  card_minimum: [409, "Cards start at MX$10 here. Pay the rest at the table."],
  received: [409, "The waiter already took this bill. Nothing to pay by card."],
  nothing_to_charge: [409, "Your credit covers this bill. Pay with credit."],
  quote_changed: [409, "The bill changed. Check it again."],
  too_many_open: [409, "You have another bill open. Finish it first."],
  already_final: [409, "This bill is no longer open"],
  ended: [409, "This ticket ended"],
  gone: [404, "This bill is gone"],
  bad_request: [400, "That is not an answer to a bill"],
};

/** The rows and RPCs, behind one seam so the money tests use fakes. */
export type BillCardStore = {
  /** pay_bill_accept_card's answer. */
  accept(args: { billId: string; consumerId: string; version: number; tokenHash: string; account: string; useCredits: boolean }): Promise<Record<string, unknown>>;
  /** Names `pi` on the open row (guarded: only while it names none, or
   *  already this one); true when the row names `pi` afterwards. */
  attachPi(paymentId: string, pi: string): Promise<boolean>;
  /** Stripe said succeeded: wallet_settle_payment → pay_bill_card_paid. */
  paid(paymentId: string, pi: string): Promise<PaymentSettleOutcome>;
  /** Stripe said no: pay_bill_card_failed's answer. */
  failed(billId: string, paymentId: string, code: string): Promise<Record<string, unknown>>;
  /** The card row's fee columns (application_fee_cents, fee_collected), read now. */
  feeRow(paymentId: string): Promise<FeeRow | null>;
  /** MESITA-6768: marks the card row application_fee while it names no
   *  PaymentIntent; true when it reads so afterwards. */
  markFee(paymentId: string): Promise<boolean>;
};

export function billCardStore(admin: SupabaseClient): BillCardStore {
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return (data ?? {}) as Record<string, unknown>;
  };
  const readFeeRow = async (paymentId: string): Promise<FeeRow | null> => {
    const { data, error } = await admin.from("wallet_payments").select("application_fee_cents, fee_collected").eq("id", paymentId).maybeSingle();
    if (error) throw new Error(`payment_read: ${error.message}`);
    return (data as FeeRow | null) ?? null;
  };
  return {
    accept: (a) =>
      rpc("pay_bill_accept_card", {
        p_bill_id: a.billId,
        p_consumer_id: a.consumerId,
        p_version: a.version,
        p_token_hash: a.tokenHash,
        p_stripe_account: a.account,
        p_use_credits: a.useCredits,
      }),
    async attachPi(paymentId, pi) {
      const { error } = await attachBillCardIntent(admin, paymentId, pi);
      if (error) {
        console.error("[bill-card] attach_pi", JSON.stringify({ payment_id: paymentId, error: error.message }));
        return false;
      }
      const { data, error: readErr } = await admin.from("wallet_payments").select("stripe_payment_intent_id").eq("id", paymentId).maybeSingle();
      if (readErr) throw new Error(`payment_read: ${readErr.message}`);
      return (data as { stripe_payment_intent_id: string | null } | null)?.stripe_payment_intent_id === pi;
    },
    paid: (paymentId, pi) => settlePaidPayment(admin, paymentId, pi),
    failed: (billId, paymentId, code) =>
      rpc("pay_bill_card_failed", { p_bill_id: billId, p_payment_id: paymentId, p_error: code.slice(0, 120) }),
    feeRow: readFeeRow,
    async markFee(paymentId) {
      const { error } = await markBillCardFeeAtCharge(admin, paymentId);
      if (error) {
        console.error("[bill-card] fee_mark", JSON.stringify({ payment_id: paymentId, error: error.message }));
        return false;
      }
      return (await readFeeRow(paymentId))?.fee_collected === FEE_AT_CHARGE;
    },
  };
}

async function cancelQuietly(stripe: StripeCall, account: string, piId: string, paymentId: string): Promise<void> {
  try {
    await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: account,
      idempotencyKey: `billcard-cancel:${paymentId}:${piId}`,
    });
  } catch (err) {
    console.error("[bill-card] cancel_failed", JSON.stringify({ payment_id: paymentId, code: stripeErrorCode(err) }));
  }
}

export type BillCardArgs = {
  billId: string;
  consumerId: string;
  version: number;
  tokenHash: string;
  account: string;
  /** The guest's platform customer and the saved card on it (ownCard checked). */
  customer: string;
  platformPm: string;
  publishableKey: string | null;
  placeName: string | null;
  /** money_config.collect_fee as the caller read it (fee.ts): on, the charge
   *  carries Mesita's stored fee to Mesita. Off today (MESITA-6768). */
  collectFee?: boolean;
  /** The guest's credits switch (MESITA-7096): false charges the whole bill. */
  useCredits?: boolean;
};

/** The guest's Pay by card, from the accept to Stripe's first answer. A
 *  thrown error is the door's 5xx: a row that names no PaymentIntent is
 *  released by the cron after 15 minutes; one that names it, by its PI. */
export async function runBillCard(store: BillCardStore, stripe: StripeCall, args: BillCardArgs): Promise<BillCardOk | BillCardRefusal> {
  const a = await store.accept({ billId: args.billId, consumerId: args.consumerId, version: args.version, tokenHash: args.tokenHash, account: args.account, useCredits: args.useCredits !== false });
  if (a.ok !== true) {
    const code = typeof a.code === "string" ? a.code : "refused";
    const [status, error] = ACCEPT_REFUSALS[code] ?? [409, "That did not go through. Try again."];
    const { ok: _ok, code: _c, ...detail } = a;
    return refuse(status, code, error, Object.keys(detail).length ? detail : undefined);
  }
  const outcome = a.outcome === "replayed" ? "replayed" : "accepted";
  if (a.status === "closed") return { ok: true, outcome, attempt_id: args.billId, status: "closed", payment_id: null, card: null };
  const paymentId = String(a.payment_id);
  const account = String(a.stripe_account);
  const currency = String(a.currency);
  const charge = Number(a.charge_cents);
  if (!Number.isInteger(charge) || charge <= 0) throw new Error(`bill_card_charge: ${String(a.charge_cents)}`);
  const done = (status: "closed" | "charging", card: CardStep | null): BillCardOk => ({
    ok: true,
    outcome,
    attempt_id: args.billId,
    status,
    payment_id: paymentId,
    card,
  });
  if (a.payment_status === "paid") return done("closed", null);
  if (a.payment_status !== "open" && a.payment_status !== "opening") {
    return refuse(409, "confirming", "We're checking this payment. Wait a moment.");
  }

  const fail = async (code: string, piId: string | null) => {
    if (piId) await cancelQuietly(stripe, account, piId, paymentId);
    const r = await store.failed(args.billId, paymentId, code);
    return { version: r.version ?? null, bill: r.outcome ?? null };
  };

  /** Confirm the named PaymentIntent, always under the row's one key, so a
   *  replay of a confirm that already ran answers Stripe's first result. A
   *  card_error leaves the PI where it really stands (requires_payment_method
   *  for a decline, but it may be processing or requires_action): read it and
   *  step on that, never assume a decline (MESITA-6660). */
  const confirm = async (piId: string): Promise<BillCardOk | BillCardRefusal> => {
    let confirmed: Record<string, unknown>;
    try {
      confirmed = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/confirm`, { use_stripe_sdk: true }, {
        stripeAccount: account,
        idempotencyKey: `billcard-confirm:${paymentId}`,
      });
    } catch (err) {
      if (inFlight(err)) return refuse(409, "in_progress", "Your payment is already on its way.");
      if (err instanceof StripeError && err.type === "card_error") {
        const after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, { stripeAccount: account });
        return await stepOf(after, false);
      }
      throw err;
    }
    return await stepOf(confirmed, false);
  };

  /** Where a PaymentIntent stands, as the guest's next step. `mayConfirm`:
   *  a PI still requires_confirmation was never confirmed (the first request
   *  died between naming and confirming), so the replay confirms it; after
   *  a confirm it is never confirmed twice. */
  const stepOf = async (pi: Record<string, unknown>, mayConfirm = true): Promise<BillCardOk | BillCardRefusal> => {
    const piId = String(pi.id);
    switch (pi.status) {
      case "succeeded": {
        const settled = await store.paid(paymentId, piId);
        if (settled === "paid" || settled === "already_paid") return done("closed", { status: "succeeded", payment_intent_id: piId });
        console.error("[bill-card] paid_unsettled", JSON.stringify({ bill_id: args.billId, payment_id: paymentId, settled }));
        return refuse(409, "confirming", "We're checking this payment. Wait a moment.");
      }
      case "processing":
        return done("charging", { status: "processing", payment_intent_id: piId });
      case "requires_confirmation":
        // Never a client_secret for a PI nobody confirmed: the phone's
        // 3-D Secure would stall the ticket until the cron's ten minutes.
        if (mayConfirm) return await confirm(piId);
        return refuse(409, "confirming", "We're checking this payment. Wait a moment.");
      case "requires_action": {
        const secret = typeof pi.client_secret === "string" ? pi.client_secret : null;
        if (!args.publishableKey || !secret) {
          const f = await fail("needs_auth_unavailable", piId);
          return refuse(409, "card_needs_auth", "This card needs a bank check we can't show. Try another card or pay at the table.", f);
        }
        return done("charging", {
          status: "requires_action",
          payment_intent_id: piId,
          client_secret: secret,
          stripe_account: account,
          publishable_key: args.publishableKey,
        });
      }
      case "canceled": {
        const f = await fail("pi_canceled", null);
        return refuse(409, "card_declined", "Card declined, try another card or pay at the table.", f);
      }
      default: {
        // requires_payment_method: declined, or a failed 3-D Secure.
        const last = (pi.last_payment_error ?? {}) as Record<string, unknown>;
        const decline = String(last.decline_code ?? last.code ?? "declined").slice(0, 64);
        const f = await fail(`card_declined:${decline}`, piId);
        return refuse(409, "card_declined", "Card declined, try another card or pay at the table.", { ...f, decline_code: decline });
      }
    }
  };

  // The same Pay again, its PaymentIntent already named: read where it stands.
  // A PaymentIntent never confirmed that disagrees with its row's fee mark
  // (a twin marked the row after this one read the switch off) is cancelled,
  // never confirmed (MESITA-6768, fee.ts intentFollowsRows).
  if (typeof a.payment_intent_id === "string" && a.payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(a.payment_intent_id)}`, undefined, { stripeAccount: account });
    if (pi.status === "requires_confirmation") {
      const row = await store.feeRow(paymentId);
      if (row && !intentFollowsRows([row], pi)) {
        const f = await fail("fee_mismatch", String(pi.id));
        return refuse(502, "card_failed", "Couldn't start the card payment. Try again or pay at the table.", f);
      }
    }
    return await stepOf(pi);
  }

  // MESITA-6768: Mesita's share of this charge, taken at the charge when
  // collection is on: the row is marked before the PaymentIntent exists, so
  // a charge with a fee always has a row that says so. A mark that fails
  // throws (the door's 5xx; the cron releases a row that names nothing).
  const feeRow = await store.feeRow(paymentId);
  if (!feeRow) throw new Error(`bill_card_row: ${paymentId}`);
  const fee = await chargeFeeParams({ markFee: (id) => store.markFee(id) }, paymentId, [feeRow], { collect: args.collectFee === true, currency });

  let pi: Record<string, unknown>;
  try {
    const cloned = await stripe("POST", "payment_methods", { customer: args.customer, payment_method: args.platformPm }, {
      stripeAccount: account,
      idempotencyKey: `billcard-clone:${paymentId}`,
    });
    pi = await stripe("POST", "payment_intents", billCardIntentParams({
      chargeCents: charge,
      currency,
      paymentMethod: String(cloned.id),
      billId: args.billId,
      paymentId,
      consumerId: args.consumerId,
      placeName: args.placeName,
      applicationFeeAmount: fee.application_fee_amount,
    }), { stripeAccount: account, idempotencyKey: `billcard-pi:${args.billId}:${args.version}` });
  } catch (err) {
    if (inFlight(err)) return refuse(409, "in_progress", "Your payment is already on its way.");
    const code = stripeErrorCode(err);
    console.error("[bill-card] start_failed", JSON.stringify({ bill_id: args.billId, payment_id: paymentId, code }));
    const f = await fail(code, null);
    return refuse(502, "card_failed", "Couldn't start the card payment. Try again or pay at the table.", { ...f, stripe_code: code });
  }
  const piId = String(pi.id);
  if (!(await store.attachPi(paymentId, piId))) {
    // Nobody could settle a PaymentIntent the row does not name.
    const f = await fail("pi_write", piId);
    return refuse(502, "card_failed", "Couldn't start the card payment. Try again or pay at the table.", f);
  }
  // A twin that read collection on may have marked the row between this
  // try's read and its create: this PaymentIntent, with no fee, is then never
  // confirmed (fee.ts chargeFollowsRows).
  if (!(await chargeFollowsRows({ read: (id) => store.feeRow(id) }, paymentId, [feeRow], fee))) {
    const f = await fail("fee_mismatch", piId);
    return refuse(502, "card_failed", "Couldn't start the card payment. Try again or pay at the table.", f);
  }

  return await confirm(piId);
}

/** The PaymentIntent's body: card only, the bill's whole card part and tip,
 *  and, only when given, application_fee_amount: Mesita's 5% of the card
 *  part (never the tip), already in Stripe's units (MESITA-6768). Its
 *  metadata is what the Connect receiver routes on (mesita_kind
 *  wallet_payment, payment_id). Pure. */
export function billCardIntentParams(args: {
  chargeCents: number;
  currency: string;
  paymentMethod: string;
  billId: string;
  paymentId: string;
  consumerId: string;
  placeName: string | null;
  applicationFeeAmount?: number;
}): Record<string, unknown> {
  return {
    amount: toStripeAmount(args.chargeCents, args.currency),
    ...(args.applicationFeeAmount !== undefined ? { application_fee_amount: args.applicationFeeAmount } : {}),
    currency: args.currency,
    payment_method: args.paymentMethod,
    payment_method_types: ["card"],
    description: `Bill · ${args.placeName ?? "Mesita place"}`.slice(0, 250),
    metadata: {
      mesita_kind: "wallet_payment",
      payment_id: args.paymentId,
      bill_id: args.billId,
      consumer_id: args.consumerId,
    },
  };
}

/** The bill's card payment while it is open on Stripe: its newest card row,
 *  with the PaymentIntent it names. Null when nothing is open there. */
async function openBillCard(admin: SupabaseClient, billId: string): Promise<OpenPayment | null> {
  const { data, error } = await admin.from("wallet_payments")
    .select("id, status, stripe_payment_intent_id, stripe_account_id, created_at, expires_at")
    .eq("bill_id", billId).eq("part", "card").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`payment_read: ${error.message}`);
  const row = data as (OpenPayment & { status: string }) | null;
  if (!row || (row.status !== "open" && row.status !== "opening") || !row.stripe_payment_intent_id || !row.stripe_account_id) return null;
  return {
    id: row.id,
    stripe_checkout_session_id: null,
    stripe_account_id: row.stripe_account_id,
    stripe_payment_intent_id: row.stripe_payment_intent_id,
    created_at: row.created_at,
    expires_at: row.expires_at,
  };
}

/** THE GUEST LEAVES THE BANK'S CHECK (MESITA-6799) to pay another way: the
 *  PaymentIntent is cancelled first, and the credit and the bill are free only
 *  once Stripe says canceled, so no bill is ever charged twice.
 *    released    the bill is open again, at version + 1
 *    paid        the bank said yes meanwhile: the bill is paid
 *    confirming  Stripe is working on it, or holds nothing to cancel yet
 *    already     no card is charging this bill: read it */
export async function leaveBillCard(
  admin: SupabaseClient,
  stripe: StripeCall,
  bill: Pick<BillRow, "id" | "status" | "tender" | "charging_at">,
  nowMs: number,
): Promise<"released" | "paid" | "confirming" | "already"> {
  if (bill.status !== "accepted" || bill.tender !== "card" || !bill.charging_at) return "already";
  const payment = await openBillCard(admin, bill.id);
  if (!payment) return "confirming";
  const outcome = await settleByPaymentIntent(admin, stripe, payment, nowMs, { letGo: true });
  if (outcome === "paid" || outcome === "already_paid") return "paid";
  return outcome === "expired" ? "released" : "confirming";
}

/** THE GUEST'S POLL AS A BACKSTOP: a card bill still confirming is read on
 *  Stripe now (settlePayment, by its PaymentIntent), under a short budget,
 *  so the phone that finished a 3-D Secure sees it paid without waiting for
 *  the webhook or the cron. Best-effort: a failure is logged, never thrown. */
export async function pollBillCard(
  admin: SupabaseClient,
  stripe: StripeCall,
  bill: Pick<BillRow, "id" | "status" | "tender" | "charging_at">,
  nowMs: number,
  budgetMs = 3000,
): Promise<PaymentSettleOutcome | null> {
  if (bill.status !== "accepted" || bill.tender !== "card" || !bill.charging_at) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    const payment = await openBillCard(admin, bill.id);
    return payment ? await settlePayment(admin, stripe, payment, nowMs, { signal: controller.signal }) : null;
  } catch (err) {
    if (!controller.signal.aborted) console.error("[bill-card] poll", JSON.stringify({ bill_id: bill.id, error: String(err).slice(0, 200) }));
    return null;
  } finally {
    clearTimeout(timer);
  }
}
