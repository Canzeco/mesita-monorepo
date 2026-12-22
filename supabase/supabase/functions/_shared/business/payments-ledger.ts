// Business › Payments' fee breakdown (MESITA-6649, parent MESITA-6645,
// Option A "Ledger"): what each payment a guest made here paid, what Stripe
// took, what Mesita takes and what the place gets, for today, this week and
// this month in the place's own clock, and one row per payment.
//
// THE MODEL (Pato, 2026-12-10). The place is the merchant of record: every
// charge runs on its own Stripe account and it pays Stripe's fee.
//
//   Bill      Stripe's fee   Mesita 5% of the card part, never the tip
//   Voucher   Stripe's fee   Mesita 5% of the price
//   Bid       Stripe's fee   Mesita 5% of what the guest paid
//   (MESITA-6768: every Mesita fee is taken at the charge, never billed
//   later; money_config.collect_fee turns it on.)
//
// WHERE EACH NUMBER COMES FROM, never worked out from a rate here:
//
//   Guest paid   the row's price less what was refunded (a voucher's or a
//                bid's amount_cents; a bill's card charge, card_cents +
//                tip_cents, MESITA-6656: the tip rides on the same charge).
//   Stripe fee   the number Stripe reported on the charge's balance
//                transaction on the place's account, stored on the row by
//                the one writer (wallet/stripe-fee.ts recordStripeFee: the
//                Connect receiver at settle, and the background read below
//                for a row whose fee Stripe had not reported yet). Null =
//                not reported yet: the page shows "—" and counts it apart.
//                A fee Mesita paid (payer 'application') is not the place's:
//                0 here. A bill's card charge (MESITA-6653) stores its fee
//                the same way on wallet_payments (MESITA-6656).
//   Mesita fee   what Mesita took at the charge (MESITA-6768): the row's
//                stored fee (application_fee_cents: a bid's 5% at accept, a
//                voucher's or a card bill's 5% at open) less what a refund
//                returned, only on a row whose charge carried it (fee.ts
//                feeAtCharge). Nothing is billed later, so a charge that
//                carried no fee (money_config.collect_fee off) shows 0.
//   You get      guest paid − Stripe fee − Mesita fee; null while the Stripe
//                fee is not reported.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { feeAtCharge } from "../wallet/fee.ts";
import { billStripeFeeStore, recordStripeFee, stripeFeeStore } from "../wallet/stripe-fee.ts";
import { runInBackground } from "../core/background.ts";
import { zoneDay, zonedInstant, zoneMonthStart } from "../core/local-time.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { isSpecialVoucher } from "../wallet/money-state.ts";
import { withoutSpecial } from "../wallet/special.ts";

export type LedgerKind = "bill" | "voucher" | "bid";
export type LedgerPeriod = "day" | "week" | "month";
export const LEDGER_PERIODS: readonly LedgerPeriod[] = ["day", "week", "month"];

/** The most rows the page is sent, newest first; the period sums count every row. */
const LEDGER_ROWS_MAX = 100;
/** The most rows one read adds up (a month at a busy place stays far under). */
const LEDGER_READ_MAX = 5000;
/** How many charges with no reported Stripe fee one read asks Stripe about, past the answer. */
export const LEDGER_FEE_BACKFILL_MAX = 5;

/** One payment as the page shows it. Amounts in the place's currency's hundredths. */
export type LedgerRow = {
  id: string;
  kind: LedgerKind;
  /** paid_at, ISO. */
  at: string;
  /** The voucher's key (voucher_200 …) on a voucher row, else null. */
  voucher: string | null;
  paid_cents: number;
  /** Null: Stripe has not reported it yet. */
  stripe_fee_cents: number | null;
  mesita_fee_cents: number;
  /** Null while the Stripe fee is unknown. */
  net_cents: number | null;
  refunded: boolean;
  /** MESITA-7718: "special" on a Special voucher's row, absent on every
   *  other. `kind` stays "voucher" (a client validates its three values);
   *  on such a row `mesita_fee_cents` is Mesita's share of the sale. */
  voucher_kind?: "special";
};

export type LedgerSum = {
  count: number;
  sales_cents: number;
  /** Σ the Stripe fees reported; `stripe_fee_missing` rows are not in it. */
  stripe_fee_cents: number;
  stripe_fee_missing: number;
  mesita_fee_cents: number;
  /** sales − Stripe fees reported − Mesita fee. */
  net_cents: number;
  /** Payments that carried no Mesita fee (the headline's N). */
  free_count: number;
};

/** `vouchers`: the voucher sums split by size, keyed by the voucher's key
 *  (voucher_200 …); they add up to `voucher` (MESITA-6713, Payments › Analytics). */
export type LedgerPeriodView = { from: string; bill: LedgerSum; voucher: LedgerSum; bid: LedgerSum; total: LedgerSum; vouchers: Record<string, LedgerSum> };

export type LedgerView = {
  currency: string;
  periods: Record<LedgerPeriod, LedgerPeriodView>;
  /** Newest first, every row since the earliest period's start, at most LEDGER_ROWS_MAX. */
  rows: LedgerRow[];
  /** How many rows there are since that start (rows may hold fewer). */
  rows_total: number;
  /** True when the read hit LEDGER_READ_MAX and the sums may be short. */
  capped: boolean;
};

/** A wallet_purchases row as this read selects it. */
export type PurchaseLedgerRaw = {
  id: string;
  voucher: string | null;
  amount_cents: number;
  refunded_cents: number | null;
  application_fee_cents: number | null;
  fee_refunded_cents: number | null;
  fee_collected: string | null;
  /** When the row opened. */
  created_at?: string | null;
  stripe_fee_cents: number | null;
  stripe_fee_currency: string | null;
  stripe_fee_payer: string | null;
  currency: string;
  paid_at: string;
};

/** A wallet_payments row (a bill) as this read selects it. */
type BillLedgerRaw = {
  id: string;
  /** The bill's part charged to the card, without the tip. */
  card_cents: number;
  /** The tip, charged on the same card (MESITA-6653). */
  tip_cents: number | null;
  refunded_cents: number | null;
  application_fee_cents: number | null;
  fee_refunded_cents: number | null;
  fee_collected: string | null;
  /** When the row opened. */
  created_at?: string | null;
  stripe_fee_cents: number | null;
  stripe_fee_currency: string | null;
  stripe_fee_payer: string | null;
  currency: string;
  paid_at: string;
};

const nonNeg = (n: number | null | undefined) => Math.max(0, Number(n ?? 0) || 0);

/** The place's part of Stripe's fee on a row: what Stripe reported, 0 when
 *  Mesita paid it, null when not reported or in another currency. Pure. */
export function placeStripeFee(row: Pick<PurchaseLedgerRaw, "stripe_fee_cents" | "stripe_fee_currency" | "stripe_fee_payer" | "currency">): number | null {
  if (row.stripe_fee_cents == null || row.stripe_fee_currency == null) return null;
  if (row.stripe_fee_payer === "application") return 0;
  if (row.stripe_fee_payer !== "account") return null;
  if (row.stripe_fee_currency.toLowerCase() !== row.currency.toLowerCase()) return null;
  return nonNeg(row.stripe_fee_cents);
}

/** Mesita's fee on a row: what it took at the charge (MESITA-6768), the
 *  stored fee (5% on a bid, a voucher or a card bill; a bid opened before MESITA-7647 keeps its 10%) less what a
 *  refund returned, only when the charge carried it (feeAtCharge). A charge
 *  that carried none owes nothing later: 0. The kind does not change the
 *  rule; the parameter stays so callers need not change. Pure. */
export function mesitaFee(
  _kind: LedgerKind,
  row: { application_fee_cents: number | null; fee_refunded_cents: number | null; fee_collected: string | null; created_at?: string | null },
): number {
  if (!feeAtCharge(row)) return 0;
  return Math.max(0, nonNeg(row.application_fee_cents) - nonNeg(row.fee_refunded_cents));
}

function rowOf(kind: LedgerKind, id: string, at: string, voucher: string | null, price: number, refunded: number, stripe: number | null, mesita: number): LedgerRow {
  const paid = Math.max(0, price - refunded);
  return {
    id,
    kind,
    at,
    voucher,
    paid_cents: paid,
    stripe_fee_cents: stripe,
    mesita_fee_cents: mesita,
    net_cents: stripe === null ? null : paid - stripe - mesita,
    refunded: refunded > 0,
  };
}

/** A voucher or bid purchase as one ledger row. Pure. */
export function purchaseRow(r: PurchaseLedgerRaw): LedgerRow {
  const kind: LedgerKind = r.voucher === "bid" ? "bid" : "voucher";
  const row = rowOf(kind, r.id, r.paid_at, kind === "voucher" ? r.voucher : null, nonNeg(r.amount_cents), nonNeg(r.refunded_cents), placeStripeFee(r), mesitaFee(kind, r));
  return isSpecialVoucher(r.voucher) ? { ...row, voucher_kind: "special" } : row;
}

/** A bill's card charge as one ledger row: the card part plus the tip
 *  (one charge, MESITA-6656), less what was refunded. Pure. */
export function billRow(r: BillLedgerRaw): LedgerRow {
  return rowOf("bill", r.id, r.paid_at, null, nonNeg(r.card_cents) + nonNeg(r.tip_cents), nonNeg(r.refunded_cents), placeStripeFee(r), mesitaFee("bill", r));
}

const emptySum = (): LedgerSum => ({ count: 0, sales_cents: 0, stripe_fee_cents: 0, stripe_fee_missing: 0, mesita_fee_cents: 0, net_cents: 0, free_count: 0 });

function add(s: LedgerSum, r: LedgerRow): void {
  s.count += 1;
  s.sales_cents += r.paid_cents;
  if (r.stripe_fee_cents === null) s.stripe_fee_missing += 1;
  else s.stripe_fee_cents += r.stripe_fee_cents;
  s.mesita_fee_cents += r.mesita_fee_cents;
  s.net_cents += r.paid_cents - (r.stripe_fee_cents ?? 0) - r.mesita_fee_cents;
  if (r.mesita_fee_cents === 0) s.free_count += 1;
}

/** The sums of the rows paid at or after `fromMs`: each kind, then the
 *  total, which is always the three added up, and the vouchers by size. Pure. */
export function ledgerSums(rows: readonly LedgerRow[], fromMs: number): Omit<LedgerPeriodView, "from"> {
  const out = { bill: emptySum(), voucher: emptySum(), bid: emptySum(), total: emptySum(), vouchers: {} as Record<string, LedgerSum> };
  for (const r of rows) {
    if (Date.parse(r.at) < fromMs) continue;
    add(out[r.kind], r);
    add(out.total, r);
    if (r.kind === "voucher" && r.voucher) add(out.vouchers[r.voucher] ??= emptySum(), r);
  }
  return out;
}

/** Where each period starts in the place's clock: today at 00:00, this
 *  week's Monday at 00:00, the 1st of this month at 00:00. Pure. */
export function ledgerStarts(now: Date, zone: string): Record<LedgerPeriod, Date> {
  const today = zoneDay(now, zone);
  const day = zonedInstant(today, "00:00", zone) ?? now;
  // The weekday of the local date (a UTC noon of that date never crosses it).
  const noon = new Date(`${today}T12:00:00Z`);
  const back = (noon.getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  const monday = new Date(noon.getTime() - back * 86_400_000).toISOString().slice(0, 10);
  const week = zonedInstant(monday, "00:00", zone) ?? day;
  return { day, week, month: zoneMonthStart(now, zone) };
}

/** The page's whole ledger from the rows read. Pure. */
export function ledgerView(rows: readonly LedgerRow[], starts: Record<LedgerPeriod, Date>, currency: string, capped = false): LedgerView {
  const earliest = Math.min(...LEDGER_PERIODS.map((p) => starts[p].getTime()));
  const inWindow = rows.filter((r) => Date.parse(r.at) >= earliest).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1));
  const periods = {} as Record<LedgerPeriod, LedgerPeriodView>;
  for (const p of LEDGER_PERIODS) periods[p] = { from: starts[p].toISOString(), ...ledgerSums(inWindow, starts[p].getTime()) };
  return { currency: currency.toUpperCase(), periods, rows: inWindow.slice(0, LEDGER_ROWS_MAX), rows_total: inWindow.length, capped };
}

const PURCHASE_SELECT =
  "id, voucher, amount_cents, refunded_cents, application_fee_cents, fee_refunded_cents, fee_collected, stripe_fee_cents, stripe_fee_currency, stripe_fee_payer, currency, paid_at, created_at, stripe_payment_intent_id, stripe_account_id";
const BILL_SELECT =
  "id, card_cents, tip_cents, refunded_cents, application_fee_cents, fee_refunded_cents, fee_collected, stripe_fee_cents, stripe_fee_currency, stripe_fee_payer, currency, paid_at, created_at, stripe_payment_intent_id, stripe_account_id";
/** A bill row is a card charge: a card part, or the card part of a card
 *  bill (part 'card') even when only its tip was charged (MESITA-6656). */
const BILL_CARD_FILTER = "card_cents.gt.0,part.eq.card";
const PAID = ["paid", "refunded", "partly_refunded"];

type ChargeRef = { stripe_fee_cents: number | null; stripe_payment_intent_id: string | null; stripe_account_id: string | null; paid_at: string };
type PurchaseRead = PurchaseLedgerRaw & ChargeRef;
type BillRead = BillLedgerRaw & ChargeRef;

/** The charges whose Stripe fee is not stored yet, one per PaymentIntent,
 *  newest first, at most LEDGER_FEE_BACKFILL_MAX. Pure. */
export function feesToBackfill(rows: readonly ChargeRef[]): Array<{ paymentIntent: string; account: string }> {
  const seen = new Set<string>();
  const out: Array<{ paymentIntent: string; account: string }> = [];
  for (const r of [...rows].sort((a, b) => Date.parse(b.paid_at) - Date.parse(a.paid_at))) {
    if (r.stripe_fee_cents != null || !r.stripe_payment_intent_id || !r.stripe_account_id) continue;
    if (seen.has(r.stripe_payment_intent_id)) continue;
    seen.add(r.stripe_payment_intent_id);
    out.push({ paymentIntent: r.stripe_payment_intent_id, account: r.stripe_account_id });
    if (out.length >= LEDGER_FEE_BACKFILL_MAX) break;
  }
  return out;
}

/** Reads the place's paid vouchers, bids and card bills of this month and
 *  this week, in this server's Stripe universe, and answers the ledger. A
 *  charge whose Stripe fee is not stored yet is asked of Stripe past the
 *  answer (the one writer, recordStripeFee), so the next read shows it. */
export async function readLedger(
  admin: SupabaseClient,
  args: {
    placeId: string; currency: string; zone: string; livemode: boolean; now?: Date; stripe: StripeCall | null;
    /** MESITA-7718: whether this caller is shown Special sales (the client
     *  asked AND the gate is on). Asked only when the place has one; absent,
     *  they are left out, rows and sums both. */
    special?: () => Promise<boolean>;
  },
): Promise<LedgerView> {
  const starts = ledgerStarts(args.now ?? new Date(), args.zone);
  const from = new Date(Math.min(...LEDGER_PERIODS.map((p) => starts[p].getTime()))).toISOString();
  const [purchases, bills] = await Promise.all([
    admin.from("wallet_purchases").select(PURCHASE_SELECT)
      .eq("place_id", args.placeId).eq("livemode", args.livemode).in("status", PAID).gte("paid_at", from)
      .order("paid_at", { ascending: false }).limit(LEDGER_READ_MAX),
    admin.from("wallet_payments").select(BILL_SELECT)
      .eq("place_id", args.placeId).eq("livemode", args.livemode).in("status", PAID).or(BILL_CARD_FILTER).gte("paid_at", from)
      .order("paid_at", { ascending: false }).limit(LEDGER_READ_MAX),
  ]);
  if (purchases.error) throw new Error(`ledger_purchases: ${purchases.error.message}`);
  if (bills.error) throw new Error(`ledger_bills: ${bills.error.message}`);
  const read = (purchases.data ?? []) as PurchaseRead[];
  const p = read.some((r) => isSpecialVoucher(r.voucher)) ? withoutSpecial(read, args.special ? await args.special() : false) : read;
  const b = (bills.data ?? []) as BillRead[];
  const stripe = args.stripe;
  const missing = stripe ? feesToBackfill(p) : [];
  // MESITA-6656: a bill's card charge whose fee is not stored yet, too.
  const missingBills = stripe ? feesToBackfill(b) : [];
  if (stripe && missing.length + missingBills.length > 0) {
    runInBackground((async () => {
      for (const m of missing) await recordStripeFee(stripeFeeStore(admin), stripe, m);
      for (const m of missingBills) await recordStripeFee(billStripeFeeStore(admin), stripe, m);
    })());
  }
  const rows = [...p.map(purchaseRow), ...b.map(billRow)];
  return ledgerView(rows, starts, args.currency, read.length >= LEDGER_READ_MAX || b.length >= LEDGER_READ_MAX);
}
