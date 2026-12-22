// application_fee.refunded · application_fee.created on Mesita's own
// account (MESITA-5839, MESITA-5888): the voucher fee's charge, read on the
// place's account, and the purchase rows it names. Split from
// platform-events.ts (MESITA-7048).

import { readOtherAccount } from "../business/payments-other-accounts.ts";
import { StripeError, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { applySpecialFeeRefunded, feeAtCharge, type FeeLedgerRow, recordFeeReturned, spreadFeeReturned } from "../wallet/fee.ts";
import { voucherKindOf } from "../wallet/money-state.ts";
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
 *  rows not marked, is acknowledged and ignored.
 *
 *  MESITA-7718, a SPECIAL purchase: the fee on its charge is Mesita's share,
 *  and what came back also clears what the place is owed back after a refund
 *  or a lost dispute (share_return_owed_cents). After the ledger took
 *  Stripe's number, each Special row hands its part of it to
 *  special_fee_refunded_apply with this event's id: applied once per event
 *  id, capped at what the row owes back. The number sent is Stripe's
 *  CUMULATIVE amount returned for that row as of this read, the same number
 *  fee_refunded_cents now holds. A purchase the function does not know is a
 *  200 and a log line; a write that fails throws, so the event answers
 *  non-2xx and Stripe delivers it again. */
export async function applicationFeeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const found = await feeCharge(deps, event, tag);
  if (isAnswer(found)) return found;
  const rows = await purchasesByPaymentIntent<FeeLedgerRow & { amount_cents: number; voucher?: string | null }>(
    deps.admin,
    found.pi,
    "id, amount_cents, application_fee_cents, fee_collected, currency, voucher",
  );
  if (!rows.some(feeAtCharge)) {
    console.log("[platform-events] fee_no_marked_row", tag, found.pi);
    return ignored("no_marked_row");
  }
  const cents = await recordFeeReturned(deps.admin, deps.payments!.stripe, found.feeId, rows);
  const special = cents === null ? [] : await specialFeeRefunded(deps, event, tag, rows, cents);
  return {
    status: 200,
    body: {
      ok: true, kind: "voucher_fee", purchase_id: rows[0].id, outcome: cents === null ? "not_recorded" : "fee_returned", fee_returned_cents: cents,
      ...(special.length > 0 ? { special } : {}),
    },
  };
}

/** The Special rows of a charge whose fee came back, each applied to what
 *  the place is owed back (MESITA-7718). Rows of any other kind are left
 *  alone, so a charge with none makes no call. */
async function specialFeeRefunded(
  deps: PlatformDeps,
  event: PlatformEvent,
  tag: string,
  rows: ReadonlyArray<FeeLedgerRow & { voucher?: string | null }>,
  returnedCents: number,
): Promise<Array<{ purchase_id: string; outcome: string; applied_cents: number }>> {
  const kindOf = new Map(rows.map((r) => [r.id, voucherKindOf(r.voucher)]));
  const out: Array<{ purchase_id: string; outcome: string; applied_cents: number }> = [];
  for (const share of spreadFeeReturned(rows, returnedCents)) {
    if (kindOf.get(share.id) !== "special") continue;
    const res = await applySpecialFeeRefunded(deps.admin, { purchaseId: share.id, eventId: event.id, feeRefundedCents: share.cents });
    if (!res.ok) {
      // The function does not know this purchase: acknowledged, logged.
      console.error("[platform-events] special_fee_unknown_purchase", tag, JSON.stringify({ purchase_id: share.id }));
      out.push({ purchase_id: share.id, outcome: "unknown_purchase", applied_cents: 0 });
      continue;
    }
    console.log("[platform-events] special_fee_refunded", tag, JSON.stringify({ purchase_id: share.id, replay: res.replay === true, applied_cents: res.applied_cents ?? 0 }));
    out.push({ purchase_id: share.id, outcome: res.replay ? "replay" : "applied", applied_cents: res.applied_cents ?? 0 });
  }
  return out;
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
