// Mesita's fee at the voucher charge (MESITA-5548, Genesis A6 build task 3).
//
// THE one module that decides whether a voucher charge carries Mesita's fee,
// how much Stripe is asked for, whether a refund returns it, and who pays
// Stripe's own processing fee. No other file decides any of the four.
//
//   The amount   is never computed here: it is the row's stored
//                application_fee_cents (the place's fee_bps at the moment of
//                the buy, voucherFeeCents, written by openPurchaseRow).
//   The switch   is money_config.collect_fee, OFF by default. Off: the
//                PaymentIntent is today's, with no application fee, and
//                Mesita receives nothing. On: the PaymentIntent carries
//                application_fee_amount = the rows' stored fee.
//   The row      remembers the answer: wallet_purchases.fee_collected is
//                'application_fee' on a charge that carries the fee and
//                'invoice' (the column's default) on one that does not. It
//                is written BEFORE the PaymentIntent is created, so a charge
//                with a fee always has rows that say so, and a retry of the
//                same tap follows the row, not a switch that moved meanwhile.
//   The key      of the PaymentIntent is the purchase's alone, whatever the
//                switch says (MESITA-5608): one purchase, one PaymentIntent.
//                Two tries of one tap that read the switch differently send
//                two bodies under it; Stripe refuses the second (400
//                idempotency_error) and voucher-card.ts reads that as "in
//                progress", releasing nothing. The try that owns the
//                PaymentIntent checks it against the rows once they name it
//                (chargeFollowsRows) and before it can take money.
//   The refund   of a row marked 'application_fee' asks Stripe to return the
//                fee's share with the money (refund_application_fee; Stripe
//                returns it in proportion). The ledger's share is
//                fee_refunded_cents, written by wallet_refund_purchase.
//   The payer    of Stripe's processing fee is FEE_PAYER. Stripe fixes it on
//                the connected account at creation (controller.fees.payer)
//                and it can never change, so it is a property of the
//                account, not of the charge: the charge is the same either
//                way.
//
// Switching collect_fee on waits for the Stripe Mexico platform
// (MESITA-5077): today's US platform is refused an application fee on a
// Mexican account (MESITA-3280). The switch is Pato's.

import { toStripeAmount } from "./money.ts";

/** Who pays Stripe's processing fee. */
export type FeePayer = "application" | "account";

/** decision (MESITA-5548, Genesis open question 1): Mesita pays Stripe's
 *  fee out of its 5%, so the place keeps 95%. Flip this one word to
 *  "account" for "the place pays Stripe's fee" (configuration B). */
export const FEE_PAYER: FeePayer = "application";

/** `controller.fees` for a NEW Connect account. `collecting` false is
 *  today's accounts (the place pays Stripe: no fee reaches Mesita to pay it
 *  from). True is the posture for the accounts the Mexican platform creates
 *  (MESITA-5077); an existing account keeps the payer it was created with. */
export function controllerFees(collecting: boolean): { payer: FeePayer } {
  return { payer: collecting ? FEE_PAYER : "account" };
}

/** wallet_purchases.fee_collected on a charge that carries the fee. */
export const FEE_AT_CHARGE = "application_fee";

/** The fee columns of a purchase (or payment) row. */
export type FeeRow = { application_fee_cents?: number | null; fee_collected?: string | null };

/** Whether this row's charge carried Mesita's fee, so its refund returns
 *  the fee's share (refund_application_fee). Pure. */
export function feeAtCharge(row: FeeRow): boolean {
  return row.fee_collected === FEE_AT_CHARGE && (row.application_fee_cents ?? 0) > 0;
}

/** The stored fee of one charge's rows (a basket is several), in the
 *  ledger's units. Pure. */
export function storedFeeCents(rows: readonly FeeRow[]): number {
  return rows.reduce((sum, r) => sum + Math.max(0, r.application_fee_cents ?? 0), 0);
}

/** The one write this module needs: mark the lead and every follower
 *  'application_fee' while none has a PaymentIntent; true when they all read
 *  so afterwards. */
export type FeeStore = { markFee?(leadId: string): Promise<boolean> };

/** Whether the PaymentIntent this try created still says what the rows say,
 *  read AFTER the rows name it (MESITA-5608). From then on no mark can land
 *  (markFee writes only rows with no PaymentIntent), so the answer is final.
 *
 *  A try that sent the fee marked its rows first and a mark is never undone:
 *  true. A try that sent none can have been overtaken: a twin that read the
 *  switch on marked the rows between this try's read and its PaymentIntent.
 *  The twin's own create was refused by Stripe (same key, other body), so
 *  this PaymentIntent, with no fee, is the only one. False then: the caller
 *  cancels it and fails the rows before anything is confirmed, so no row
 *  says "fee taken at the charge" over a charge that took none. */
export async function chargeFollowsRows(
  store: { read(id: string): Promise<FeeRow | null> },
  leadId: string,
  rows: readonly FeeRow[],
  sent: { application_fee_amount?: number },
): Promise<boolean> {
  if (sent.application_fee_amount !== undefined) return true;
  if (storedFeeCents(rows) <= 0) return true;
  const lead = await store.read(leadId);
  return lead !== null && lead.fee_collected !== FEE_AT_CHARGE;
}

/** The fee part of a voucher PaymentIntent's create params: `{}` (today's
 *  charge, byte for byte) or `{ application_fee_amount }`.
 *
 *  The charge carries the fee when the switch is on, or when an earlier try
 *  of the same tap already marked its rows. The rows are marked first; a mark
 *  that fails throws, so no PaymentIntent with a fee exists without rows
 *  that name it (the caller's row stays `opening` and the cron fails it). */
export async function chargeFeeParams(
  store: FeeStore,
  leadId: string,
  rows: readonly FeeRow[],
  args: { collect: boolean; currency: string },
): Promise<{ application_fee_amount?: number }> {
  const marked = rows.filter((r) => r.fee_collected === FEE_AT_CHARGE).length;
  if (!args.collect && marked === 0) return {};
  const cents = storedFeeCents(rows);
  if (cents <= 0) return {};
  if (marked < rows.length) {
    if (!store.markFee || !(await store.markFee(leadId))) throw new Error("fee_mark_failed");
  }
  return { application_fee_amount: toStripeAmount(cents, args.currency) };
}
