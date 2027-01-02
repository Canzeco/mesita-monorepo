// application_fee.refunded · application_fee.created on Mesita's own
// account (MESITA-5839, MESITA-5888): the voucher fee's charge, read on the
// place's account, and the purchase rows it names. Split from
// platform-events.ts (MESITA-7048).

import { readOtherAccount } from "../business/payments-other-accounts.ts";
import { StripeError, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { feeAtCharge, type FeeLedgerRow, recordFeeReturned } from "../wallet/fee.ts";
import { purchasesByPaymentIntent } from "../wallet/purchase-pi.ts";
import { recordStripeFee, stripeFeeStore } from "../wallet/stripe-fee.ts";
import { failed, ignored, type PlatformDeps, type PlatformEvent } from "./platform-event-deps.ts";
import { paymentIntentOf } from "./platform-event-target.ts";

// ── application_fee.refunded ───────────────────────────────────────────────

/** An ApplicationFee event's charge, read on the place's account, and the
 *  PaymentIntent it names; or the answer that ends the event. The fee names
 *  its charge and the place's account. An account that is not one of ours
 *  and a charge Stripe refuses to show (a 4xx but 429, MESITA-5888) are
 *  acknowledged and ignored: Stripe's retries could never change either. A
 *  5xx, a 429 or a network failure throws, so the event answers 500 and
 *  Stripe retries. */
async function feeCharge(
  deps: PlatformDeps,
  event: PlatformEvent,
  tag: string,
): Promise<{ feeId: string; account: string; pi: string } | EventAnswer> {
  const fee = event.data?.object ?? {};
  const feeId = typeof fee.id === "string" && fee.id.startsWith("fee_") ? fee.id : null;
  const chargeId = stripeObjectId(fee.charge);
  const account = stripeObjectId(fee.account);
  if (!feeId || !chargeId || !account) {
    console.log("[platform-events] fee_shape", tag);
    return ignored("fee_shape");
  }
  const { data: acct, error: acctErr } = await deps.admin.from("place_payment_accounts").select("stripe_account_id")
    .eq("stripe_account_id", account).maybeSingle();
  if (acctErr) throw new Error(`account_read: ${acctErr.message}`);
  // MESITA-7108: or an account the place had before.
  if (!acct && !(await readOtherAccount(deps.admin, account))) {
    console.log("[platform-events] unknown_account", tag, account);
    return ignored("unknown_account");
  }
  let charge: Record<string, unknown>;
  try {
    charge = await deps.payments!.stripe("GET", `charges/${encodeURIComponent(chargeId)}`, undefined, { stripeAccount: account });
  } catch (err) {
    if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
      console.error("[platform-events] charge_unreadable", tag, JSON.stringify({ charge: chargeId, account, status: err.httpStatus, code: err.code }));
      return ignored("charge_unreadable");
    }
    throw err;
  }
  const pi = paymentIntentOf(charge);
  if (!pi || stripeObjectId(charge.application_fee) !== feeId) {
    console.log("[platform-events] fee_unmatched", tag, chargeId);
    return ignored("fee_unmatched");
  }
  return { feeId, account, pi };
}

function isAnswer(v: unknown): v is EventAnswer {
  return !!v && typeof v === "object" && "status" in v && "body" in v;
}

/** Mesita's fee on a voucher charge came back, in part or whole, by
 *  Mesita's refund or by hand in Stripe's dashboard. The charge (feeCharge)
 *  names the PaymentIntent, and the PaymentIntent the purchase rows. Only
 *  rows marked 'application_fee' take a number, and it is Stripe's
 *  cumulative amount_refunded read now (recordFeeReturned), so a replay, a
 *  late delivery or the Connect receiver landing first all end on one
 *  number. A fee of an account or a charge that is not one of ours, or of
 *  rows not marked, is acknowledged and ignored. */
export async function applicationFeeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const found = await feeCharge(deps, event, tag);
  if (isAnswer(found)) return found;
  const rows = await purchasesByPaymentIntent<FeeLedgerRow & { amount_cents: number }>(
    deps.admin,
    found.pi,
    "id, amount_cents, application_fee_cents, fee_collected, currency",
  );
  if (!rows.some(feeAtCharge)) {
    console.log("[platform-events] fee_no_marked_row", tag, found.pi);
    return ignored("no_marked_row");
  }
  const cents = await recordFeeReturned(deps.admin, deps.payments!.stripe, found.feeId, rows);
  return {
    status: 200,
    body: { ok: true, kind: "voucher_fee", purchase_id: rows[0].id, outcome: cents === null ? "not_recorded" : "fee_returned", fee_returned_cents: cents },
  };
}

/** MESITA-5888: Stripe created Mesita's fee on a voucher charge, so the
 *  platform's side of the charge now exists: Stripe's processing fee is
 *  stored on the purchase rows by its one writer (recordStripeFee, once per
 *  row), the same number the admin ticket would read later. A charge with no
 *  rows of ours is ignored; Stripe having no fee line yet is a 200 (the
 *  ticket still reads it later); a read that failed is a 500, so Stripe
 *  delivers again. */
export async function applicationFeeCreated(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const found = await feeCharge(deps, event, tag);
  if (isAnswer(found)) return found;
  const store = stripeFeeStore(deps.admin);
  const rows = await store.rows(found.pi);
  if (rows.length === 0) {
    console.log("[platform-events] fee_no_rows", tag, found.pi);
    return ignored("no_rows");
  }
  const outcome = await recordStripeFee(store, deps.payments!.stripe, { paymentIntent: found.pi, account: found.account });
  if (outcome === "failed") return failed(event, "stripe_fee_failed", `the Stripe fee of ${found.pi} could not be stored`);
  return { status: 200, body: { ok: true, kind: "voucher_stripe_fee", purchase_id: rows[0].id, outcome } };
}
