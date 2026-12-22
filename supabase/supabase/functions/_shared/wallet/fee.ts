// Mesita's fee at the voucher charge (MESITA-5548, Genesis A6 build task 3).
//
// THE one module that decides whether a voucher charge carries Mesita's fee,
// how much Stripe is asked for, whether a refund returns it, and who pays
// Stripe's own processing fee. No other file decides any of the four.
//
//   The amount   is computed here and nowhere else (MESITA-5610):
//                voucherFeeCents, the voucher's price times the place's
//                fee_bps at the moment of the buy. openPurchaseRow stores it
//                on the row (application_fee_cents) and the charge only ever
//                reads the stored number, so a fee that moves in
//                configuration never changes a purchase already opened.
//   The switch   is money_config.collect_fee (MESITA-6768: every Mesita
//                fee is taken at the charge, never billed later). It is
//                the ONE switch that turns collection on, for vouchers,
//                card bills (bills/bill-card.ts) and bids (bid-charge.ts)
//                alike, and it stays off until a live-mode test shows
//                Stripe takes Mesita's application fee on a Mexican
//                account. Off: the PaymentIntent carries no application
//                fee and Mesita receives nothing. On: it carries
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
//                idempotency_error) and voucher-card-gates.ts reads that as "in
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
//   A refund     is never Mesita's to make (MESITA-7114). One the place makes
//                on its own Stripe account and a lost dispute return none of
//                the fee: Stripe returns an application fee only when the
//                platform asks, and Mesita does not (decision, MESITA-5609),
//                so Mesita keeps it.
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
//   Special      vouchers (MESITA-7718) use the same column and the same
//                mark for another number and another switch. The row's
//                application_fee_cents holds MESITA'S SHARE of the sale,
//                specialShareCents: the price less the place's share
//                (special_config.place_share_bps, 10%), so Mesita 90% and
//                the place 10%; wallet_open_purchase recomputes it and
//                refuses a row that disagrees. Its switch is
//                money_config.collect_special_share, never collect_fee
//                (collectSwitchFor picks by the voucher's kind; a Special
//                voucher is bought alone, so one purchase has one switch).
//                Both switches off is today's charge. A Special purchase
//                paid without the mark owes its share (specialShareOwedCents;
//                SQL keeps it in share_owed_cents). A refund or a lost
//                dispute returns none of the share by code: what the place
//                is owed back is share_return_owed_cents, cleared when
//                application_fee.refunded reports it (applySpecialFeeRefunded)
//                or when an admin settles it.
//
// Pato, 2026-12-13 (MESITA-6768): "10% is instantly, not billed monthly …
// stripe sends the restaurant 90% and 10% to ours. then we pay the stripe
// fee ourselves. same for bill and vouchers." The monthly bill
// (cron-bid-fee-charge) is gone; nothing collects a fee after the charge.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { bps, fromStripeAmount, MESITA_FEE_BPS_VOUCHER, MONEY_CURRENCY, SPECIAL_CONFIG_DEFAULT, type SpecialConfig, toStripeAmount, voucherPriceCents, type VoucherPriceTable } from "./money.ts";
import { type MoneyVoucherKey, voucherKindOf } from "./money-state.ts";

/** Who pays Stripe's processing fee. */
type FeePayer = "application" | "account";

/** Who pays Stripe's processing fee on the accounts created today: the
 *  place. Pato, 2026-12-13 (MESITA-6768): Mesita pays it. That moves only
 *  with the account's controller (payments-connect.ts CONNECT_CONTROLLER,
 *  fees.payer = application), which waits for the test-mode probe
 *  (scripts/stripe-fee-payer-probe.ts) to pass for a Mexican account; the
 *  payer can never change on an account once created. */
export const FEE_PAYER: FeePayer = "account";

/** `controller.fees` for a NEW Connect account. `collecting` false is
 *  today's accounts (the place pays Stripe: no fee reaches Mesita to pay it
 *  from). True is the posture for the accounts the Mexican platform creates
 *  (MESITA-5077); an existing account keeps the payer it was created with. */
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
 *  only, never the bonus. fee_bps is placeFeeBps's: 5% for every place
 *  (MESITA-6725); the default is that same constant.
 *  The one computation of a charge's fee (MESITA-5610): its result is stored
 *  on the row when the purchase opens and read from there ever after. */
export function voucherFeeCents(key: MoneyVoucherKey, currency: string = MONEY_CURRENCY, feeBps: number = MESITA_FEE_BPS_VOUCHER, prices?: VoucherPriceTable | null): number {
  return saleSplit(voucherPriceCents(key, currency, prices) ?? 0, feeBps).fee_cents;
}

// ── Special vouchers: Mesita's share (MESITA-7718) ────────────────────────

/** Mesita's share of one Special sale: floor(price × (10000 −
 *  place_share_bps) / 10000), the price only, never the bonus. With the
 *  default 1000 the place keeps 10% and Mesita takes 90%; the floor leaves
 *  the odd cent with the place. TWIN of wallet_open_purchase's own
 *  computation, which refuses a row that disagrees (share_mismatch). Pure. */
export function specialShareCents(priceCents: number, placeShareBps: number = SPECIAL_CONFIG_DEFAULT.place_share_bps): number {
  return bps(Math.max(0, priceCents), 10000 - Math.min(Math.max(placeShareBps, 0), 10000));
}

/** How one Special sale divides: Mesita's share and the place's, which
 *  always add up to the price. Pure. */
export function specialSplit(priceCents: number, placeShareBps: number = SPECIAL_CONFIG_DEFAULT.place_share_bps): { share_cents: number; place_cents: number } {
  const share = specialShareCents(priceCents, placeShareBps);
  return { share_cents: share, place_cents: Math.max(0, priceCents) - share };
}

/** What a purchase row stores in application_fee_cents when it opens: a
 *  Special voucher's share of its price, any other voucher's fee. The one
 *  place the two are told apart. Pure. */
export function purchaseFeeCents(
  key: MoneyVoucherKey,
  currency: string,
  terms: { feeBps?: number; prices?: VoucherPriceTable | null; special?: SpecialConfig | null },
): number {
  if (voucherKindOf(key) === "special") {
    return specialShareCents(voucherPriceCents(key, currency, terms.prices) ?? 0, (terms.special ?? SPECIAL_CONFIG_DEFAULT).place_share_bps);
  }
  return voucherFeeCents(key, currency, terms.feeBps, terms.prices);
}

/** The two switches of money_config a voucher charge can follow. */
export type CollectSwitches = { collect_fee: boolean; collect_special_share: boolean };

/** Whether this purchase's charge carries its application fee: a Special
 *  purchase follows collect_special_share and nothing else, every other
 *  purchase follows collect_fee and nothing else. `voucher` is the lead's
 *  key (a Special voucher is bought alone, so the lead is the purchase). On
 *  a replay pass the STORED row's key, never the request's. Pure. */
export function collectSwitchFor(voucher: string | null | undefined, config: CollectSwitches): boolean {
  return voucherKindOf(voucher) === "special" ? config.collect_special_share === true : config.collect_fee === true;
}

/** Mesita's share a paid Special purchase still owes because its charge
 *  carried none (the switch went off between the open and the charge): the
 *  stored share; 0 for a marked row and for any other kind. SQL writes the
 *  same number to share_owed_cents when the purchase is credited. Pure. */
export function specialShareOwedCents(row: FeeRow & { voucher?: string | null }): number {
  if (voucherKindOf(row.voucher) !== "special" || feeAtCharge(row)) return 0;
  return Math.max(0, row.application_fee_cents ?? 0);
}

/** The place's voucher fee in basis points: 5%, every place, always
 *  (MESITA-6725, Pato, 2026-12-11; one rate for every country). Whatever
 *  a credit line recorded on the day it was signed (its fee range stays on
 *  the line, as signed) is no longer read. The argument is kept so callers
 *  that pass place_credit_limit_info.fee_bps need not change. */
export function placeFeeBps(_raw?: unknown): number {
  return MESITA_FEE_BPS_VOUCHER;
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

/** Whether this row's charge carried Mesita's fee. Pure. */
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
type FeeStore = { markFee?(leadId: string): Promise<boolean> };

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

/** How a marked row's fee_refunded_cents can stay behind Stripe's number: the
 *  ApplicationFee is in another currency than its rows, so nothing is recorded
 *  (recordFeeReturned). It is a finding on Admin's Money issues
 *  (wallet_reconcile_findings, the table the nightly check writes; no nightly
 *  run clears this key, so it stays open, whatever its age, until Pato marks
 *  it resolved; one that happens again after that lists again, MESITA-5888). */
export const FEE_FINDING_CURRENCY = "fee_currency_mismatch";

/** Writes (or bumps) the finding on a purchase row, through
 *  wallet_note_finding (MESITA-5888): a finding Pato already marked resolved
 *  that happens again on the same purchase takes a new id, so it lists again
 *  on Money issues; an unresolved one is only bumped. The finding takes the
 *  purchase's Stripe mode in SQL. A failure throws, so the receiver answers
 *  500 and Stripe retries. */
async function noteFeeFinding(admin: SupabaseClient, purchaseId: string, detail: Record<string, unknown>): Promise<void> {
  const { error } = await admin.rpc("wallet_note_finding", {
    p_check: FEE_FINDING_CURRENCY,
    p_subject_kind: "purchase",
    p_subject_id: purchaseId,
    p_detail: detail,
  });
  if (error) throw new Error(`fee_finding: ${error.message}`);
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
    await noteFeeFinding(admin, marked[0].id, detail);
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
  return returned;
}

// ── Special: the share Stripe returned (MESITA-7718) ───────────────────────

/** What special_fee_refunded_apply answered. */
export type SpecialFeeRefundedResult = {
  ok: boolean;
  code?: string;
  /** True when this event id was applied before: nothing was written now. */
  replay?: boolean;
  /** What this event cleared of share_return_owed, capped at what is owed. */
  applied_cents?: number;
  share_return_owed_cents?: number;
};

/** One application_fee.refunded event on a Special purchase: hands Stripe's
 *  number for this row to special_fee_refunded_apply, which is idempotent per
 *  event id and caps the amount at what the row owes back. A failed call or
 *  an `ok: false` answer throws, so the receiver answers non-2xx and Stripe
 *  delivers again; `not_found` is the caller's to turn into 200 + a log
 *  (returned, never thrown). */
export async function applySpecialFeeRefunded(
  admin: SupabaseClient,
  args: { purchaseId: string; eventId: string; feeRefundedCents: number },
): Promise<SpecialFeeRefundedResult> {
  const { data, error } = await admin.rpc("special_fee_refunded_apply", {
    p_purchase_id: args.purchaseId,
    p_event_id: args.eventId,
    p_fee_refunded_cents: Math.max(0, Math.floor(args.feeRefundedCents)),
  });
  if (error) throw new Error(`special_fee_refunded_apply: ${error.message}`);
  const res = (data ?? {}) as SpecialFeeRefundedResult;
  if (res.ok) return res;
  if (res.code === "not_found") return res;
  throw new Error(`special_fee_refunded_apply: ${res.code ?? "unknown"}`);
}
