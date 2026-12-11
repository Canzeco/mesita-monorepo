// Mesita's fee at the charge (MESITA-5548, Genesis A6 build task 3).
//
// THE RATES (Pato, 2026-12-11, MESITA-6459): a voucher and a bill carry 0%
// of Mesita's fee; a bid carries 10% of its amount (bidFeeCents). The place
// pays Stripe's own fee on every charge (fees.payer = account). So a voucher
// row stores application_fee_cents 0 and its charge never carries an
// application fee, whatever collect_fee says; only a bid's charge can.
//
// THE one module that decides whether a charge carries Mesita's fee,
// how much Stripe is asked for, whether a refund returns it, and who pays
// Stripe's own processing fee. No other file decides any of the four.
//
//   The amount   is computed here and nowhere else (MESITA-5610):
//                voucherFeeCents, the voucher's price times the place's
//                fee_bps at the moment of the buy. openPurchaseRow stores it
//                on the row (application_fee_cents) and the charge only ever
//                reads the stored number, so a fee that moves in
//                configuration never changes a purchase already opened.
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
//                (chargeFollowsRows) and before it can take money; the same
//                tap's replay applies the same rule to the PaymentIntent it
//                reads (intentFollowsRows, MESITA-5838), and so does every
//                settle path: the Wallet read, the cron and the Connect
//                receiver (purchase-pi.ts correctFeeMark, MESITA-5888). A PaymentIntent
//                that already took money without the fee is never cancelled:
//                its rows' mark is corrected to 'invoice' instead, so no row
//                says "fee taken at the charge" over a charge that took none.
//   The refund   Mesita makes of a row marked 'application_fee' asks Stripe to
//                return the fee's share with the money
//                (refund_application_fee; Stripe returns it in proportion).
//                A refund the place makes on its own Stripe account and a
//                lost dispute return none: Stripe returns an application fee
//                only when the platform asks, and Mesita does not ask on
//                those two (decision, MESITA-5609), so Mesita keeps the fee.
//   The ledger   says what Stripe says (MESITA-5609): fee_refunded_cents of
//                a marked row is the charge's ApplicationFee.amount_refunded,
//                read from Stripe after every refund and lost dispute and
//                written by wallet_fee_returned (recordFeeReturned). It is
//                never a share worked out here. A fee returned by hand in
//                Stripe's dashboard reaches the rows through Mesita's own
//                webhook (application_fee.refunded, MESITA-5839), and a row
//                that cannot take Stripe's number is a finding on Admin's
//                Money issues (noteFeeFinding), never a console line alone.
//   The payer    of Stripe's processing fee is FEE_PAYER. Stripe fixes it on
//                the connected account at creation (controller.fees.payer)
//                and it can never change, so it is a property of the
//                account, not of the charge: the charge is the same either
//                way.
//
// Switching collect_fee on waits for Stripe: today's US platform is refused
// an application fee on a Mexican account (live answer 2026-11-08,
// MESITA-3280; Stripe staff call MX an undocumented exception that depends
// on the platform's own configuration, MESITA-6459). Pato asks Stripe
// support to enable it; US and Canadian places could carry it now. The
// switch is Pato's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { bps, fromStripeAmount, MESITA_FEE_BPS_BID, MESITA_FEE_BPS_VOUCHER, MONEY_CURRENCY, toStripeAmount, voucherPriceCents, type VoucherPriceTable } from "./money.ts";
import type { MoneyVoucherKey } from "./money-state.ts";

/** Who pays Stripe's processing fee. */
export type FeePayer = "application" | "account";

/** Who pays Stripe's processing fee once a fee is collected. Unread while
 *  every account is created with collecting false (business/payments.ts):
 *  the place pays Stripe's fee on every charge (Pato, 2026-12-11,
 *  MESITA-6459), and an existing account's payer can never change. */
export const FEE_PAYER: FeePayer = "application";

/** `controller.fees` for a NEW Connect account. `collecting` false is
 *  today's accounts (the place pays Stripe). True is kept for a platform
 *  that collects at the charge and pays Stripe out of it (MESITA-5077,
 *  canceled); an existing account keeps the payer it was created with. */
export function controllerFees(collecting: boolean): { payer: FeePayer } {
  return { payer: collecting ? FEE_PAYER : "account" };
}

/** wallet_purchases.fee_collected on a charge that carries the fee. The one
 *  place the word is written (MESITA-5610): every reader and the writer
 *  (purchases.ts, markPurchaseFeeAtCharge) import it. */
export const FEE_AT_CHARGE = "application_fee";

/** Stripe's name for Mesita's fee among a balance transaction's fee_details
 *  lines (`type`). It is the word the mark borrows, so it is spelled here
 *  too: stripe-fee.ts skips that line when it adds up Stripe's own fee. */
export const STRIPE_FEE_LINE_OF_MESITA = FEE_AT_CHARGE;

/** Mesita's fee on one voucher: floor(price × fee_bps / 10000), the price
 *  only, never the bonus. fee_bps is placeFeeBps, 0% (MESITA-6459), so the
 *  answer is 0 for every voucher; the argument stays for the tests.
 *  The one computation of a voucher charge's fee (MESITA-5610): its result is
 *  stored on the row when the purchase opens and read from there ever after. */
export function voucherFeeCents(key: MoneyVoucherKey, currency: string = MONEY_CURRENCY, feeBps: number = MESITA_FEE_BPS_VOUCHER, prices?: VoucherPriceTable | null): number {
  return saleSplit(voucherPriceCents(key, currency, prices) ?? 0, feeBps).fee_cents;
}

/** The place's voucher fee in basis points: 0%, every place, always (Pato,
 *  2026-12-11, MESITA-6459: vouchers and bills carry no Mesita fee; it was
 *  5% from MESITA-6354 until then). Whatever a credit line recorded on the
 *  day it was signed (its fee range stays on the line, as signed) is not
 *  read. The argument is kept so callers that pass
 *  place_credit_limit_info.fee_bps need not change. */
export function placeFeeBps(_raw?: unknown): number {
  return MESITA_FEE_BPS_VOUCHER;
}

/** How a bid's amount divides (MESITA-6459): Mesita's 10% of the amount,
 *  the place the rest, before Stripe's own fee, which the place pays.
 *  MX$1,000 → Mesita MX$100, the place MX$900. The twin of the fee
 *  wallet_bid_accept_open stores on the bid's purchase row. Pure. */
export function bidSplit(amountCents: number): { fee_cents: number; place_cents: number } {
  return saleSplit(amountCents, MESITA_FEE_BPS_BID);
}

/** How one sale at `priceCents` divides (MESITA-5695): Mesita's fee is
 *  floor(price × fee_bps / 10000), the place receives the rest, so the two
 *  always add up to the price. The bonus is never in it. Pure. */
export function saleSplit(priceCents: number, feeBps: number): { fee_cents: number; place_cents: number } {
  const fee = bps(priceCents, feeBps);
  return { fee_cents: fee, place_cents: priceCents - fee };
}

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
 *  A try that sent the fee marked its rows first, and a mark is undone only
 *  over a charge that already took money without the fee: true. A try that sent none can have been overtaken: a twin that read the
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

/** wallet_purchases.fee_collected on a charge that carried no fee: the
 *  column's default. Written by one statement only, the correction of a mark
 *  over a charge that already took money without the fee (MESITA-5838,
 *  purchases.ts markPurchaseFeeNotTaken). */
export const NO_FEE_AT_CHARGE = "invoice";

/** The same rule as chargeFollowsRows, on the same tap's replay
 *  (MESITA-5838), from the PaymentIntent the replay already read: false
 *  when any of the rows says 'application_fee' with a stored fee and the
 *  PaymentIntent carries no application_fee_amount. Rows with no mark, or
 *  with no stored fee, have nothing to disagree on (every row while
 *  collect_fee is off). A PaymentIntent WITH a fee over unmarked rows cannot
 *  exist (the mark is written before the create). Pure. */
export function intentFollowsRows(rows: readonly FeeRow[], pi: Record<string, unknown>): boolean {
  if (!rows.some((r) => r.fee_collected === FEE_AT_CHARGE)) return true;
  if (storedFeeCents(rows) <= 0) return true;
  const fee = pi.application_fee_amount;
  return typeof fee === "number" && fee > 0;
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

// ── What Stripe returned of the fee (MESITA-5609) ──────────────────────────

/** A purchase row as the fee's ledger needs it. */
export type FeeLedgerRow = FeeRow & { id: string; currency?: string | null };

/** Stripe's cumulative fee returned on one charge, as each marked row's
 *  cumulative share: in the rows' order (the one order every refund path
 *  spreads over, purchasesByPaymentIntent), row i takes min(its fee, what is
 *  left). The twin of spreadGone: Stripe returns the fee in proportion to the
 *  money refunded, and the money is spread over the rows the same way. A
 *  single purchase is one row with all of it. Pure. */
export function spreadFeeReturned(rows: readonly FeeLedgerRow[], returnedCents: number): Array<{ id: string; cents: number }> {
  let left = Math.max(0, returnedCents);
  return rows.filter(feeAtCharge).map((r) => {
    const cents = Math.min(Math.max(0, r.application_fee_cents ?? 0), left);
    left -= cents;
    return { id: r.id, cents };
  });
}

function feeIdOf(ref: unknown): string | null {
  if (typeof ref === "string") return ref || null;
  if (ref && typeof ref === "object") return String((ref as { id?: unknown }).id ?? "") || null;
  return null;
}

// ── A fee row that disagrees with Stripe (MESITA-5839) ─────────────────────

/** The two ways a marked row's fee_refunded_cents can stay behind Stripe's
 *  number, each a finding on Admin's Money issues (wallet_reconcile_findings,
 *  the table the nightly check writes; no nightly run ever clears these two
 *  keys, so each stays open, whatever its age, until Pato marks it resolved
 *  or the fee is recorded; one that happens again after it was resolved
 *  lists again, MESITA-5888):
 *    fee_currency_mismatch  the ApplicationFee is in another currency than
 *                           its rows: nothing is recorded (recordFeeReturned)
 *    fee_returned_failed    Mesita's own refund went through but the fee read
 *                           after it failed (money-admin.ts noteFeeReturned);
 *                           the Connect receiver's charge.refunded and the
 *                           platform's application_fee.refunded read it again
 *                           and clear the finding once the number is written */
export const FEE_FINDING_CURRENCY = "fee_currency_mismatch";
export const FEE_FINDING_READ_FAILED = "fee_returned_failed";
export type FeeFinding = typeof FEE_FINDING_CURRENCY | typeof FEE_FINDING_READ_FAILED;

/** Writes (or bumps) the finding on a purchase row, through
 *  wallet_note_finding (MESITA-5888): a finding Pato already marked resolved
 *  that happens again on the same purchase takes a new id, so it lists again
 *  on Money issues; an unresolved one is only bumped. The finding takes the
 *  purchase's Stripe mode in SQL. A failure throws: the caller decides
 *  whether that answers 500 (a receiver) or is logged (a door whose refund
 *  already went through). */
export async function noteFeeFinding(admin: SupabaseClient, check: FeeFinding, purchaseId: string, detail: Record<string, unknown>): Promise<void> {
  const { error } = await admin.rpc("wallet_note_finding", {
    p_check: check,
    p_subject_kind: "purchase",
    p_subject_id: purchaseId,
    p_detail: detail,
  });
  if (error) throw new Error(`fee_finding: ${error.message}`);
}

/** Once Stripe's number is on the rows, a fee_returned_failed finding on
 *  them says nothing true any more: it is removed. Never throws: the fee is
 *  recorded, and a finding left behind is only one Pato marks resolved. */
async function clearFeeReadFailed(admin: SupabaseClient, purchaseId: string): Promise<void> {
  try {
    const { error } = await admin.from("wallet_reconcile_findings").delete()
      .eq("check_key", FEE_FINDING_READ_FAILED).eq("subject_kind", "purchase").eq("subject_id", purchaseId);
    if (error) console.error("[fee] fee_finding_clear", JSON.stringify({ purchase: purchaseId, error: error.message }));
  } catch (err) {
    console.error("[fee] fee_finding_clear", JSON.stringify({ purchase: purchaseId, error: String(err).slice(0, 200) }));
  }
}

/** Writes on a charge's rows what Stripe has returned of Mesita's fee, and
 *  answers it in the ledger's units; null when there is nothing to read.
 *
 *  `feeRef` is the charge's `application_fee` (its id, or the object). The
 *  ApplicationFee lives on Mesita's own account, so it is read with no
 *  Stripe-Account, and always read now: the number is Stripe's cumulative
 *  amount_refunded, never one worked out from the refund. A refund the place
 *  made on its own Stripe account and a lost dispute read 0 there, so
 *  nothing is recorded for them.
 *
 *  A charge with no application fee, or rows not marked 'application_fee'
 *  (every charge while collect_fee is off), makes no Stripe call and no
 *  write. A read or write that fails throws: the Connect receiver answers
 *  500 and Stripe retries; the write only moves up (wallet_fee_returned), so
 *  a replay or two callers at once end on the same number. */
export async function recordFeeReturned(
  admin: SupabaseClient,
  stripe: StripeCall,
  feeRef: unknown,
  rows: readonly FeeLedgerRow[],
): Promise<number | null> {
  const feeId = feeIdOf(feeRef);
  const marked = rows.filter(feeAtCharge);
  if (!feeId || marked.length === 0) return null;
  const fee = await stripe("GET", `application_fees/${encodeURIComponent(feeId)}`);
  if (typeof fee.amount_refunded !== "number") throw new Error(`application_fee_shape: ${feeId}`);
  const currency = typeof fee.currency === "string" ? fee.currency.toLowerCase() : null;
  const rowCurrency = (marked[0].currency ?? "").toLowerCase();
  if (currency && rowCurrency && currency !== rowCurrency) {
    // A fee Stripe holds in another currency is not the ledger's number:
    // nothing is recorded, and Admin's Money issues says so (MESITA-5839).
    const detail = { fee: feeId, fee_currency: currency, row_currency: rowCurrency, amount_refunded: fee.amount_refunded };
    console.error("[fee] fee_currency_mismatch", JSON.stringify(detail));
    await noteFeeFinding(admin, FEE_FINDING_CURRENCY, marked[0].id, detail);
    return null;
  }
  const returned = fromStripeAmount(fee.amount_refunded, currency ?? rowCurrency);
  for (const share of spreadFeeReturned(marked, returned)) {
    if (share.cents <= 0) continue;
    const { data, error } = await admin.rpc("wallet_fee_returned", { p_purchase_id: share.id, p_fee_returned: share.cents });
    if (error) throw new Error(`wallet_fee_returned: ${error.message}`);
    const res = data as { ok?: boolean; code?: string } | null;
    if (!res?.ok) throw new Error(`wallet_fee_returned: ${res?.code ?? "unknown"}`);
  }
  await clearFeeReadFailed(admin, marked[0].id);
  return returned;
}
