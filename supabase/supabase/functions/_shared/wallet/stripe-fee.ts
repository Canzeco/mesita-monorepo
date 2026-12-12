// Stripe's own processing fee on a voucher charge (MESITA-5603), and on a
// bill's card charge (MESITA-6656: wallet_payments' twin columns, read by
// Business › Payments' Bill row; billStripeFeeStore).
//
// The admin console's voucher ticket shows it, and Mesita's net beside it.
// The number is the one Stripe reported, never worked out from a rate: the
// fee lines of a balance transaction Stripe wrote for the charge. A charge
// whose fee Stripe reports on neither side yet stores nothing, and the
// ticket reads "not recorded".
//
//   What counts   every fee line of the balance transaction but Mesita's own
//                 application fee: Stripe's fee and the tax on it.
//   Who paid      a Stripe fee line on the charge's balance transaction on the
//                 connected account means Stripe took it from the place
//                 ('account'). When Mesita is the fee payer (fee.ts FEE_PAYER,
//                 the accounts of MESITA-5077), Stripe bills the platform and
//                 that transaction carries no such line (MESITA-5847): the fee
//                 is read from the platform's side of the charge instead, the
//                 balance transaction of the charge's ApplicationFee on
//                 Mesita's own account, and stored as 'application'.
//   The wait      every Stripe read here runs under one short budget
//                 (STRIPE_FEE_READ_MS) unless the caller brings its own
//                 signal, so the Connect receiver never holds Stripe's
//                 webhook open on it.
//   A basket      is several rows on one charge (MESITA-3841): the fee is
//                 spread over them by price, in the one order every refund
//                 spreads over, so the parts add up to Stripe's number.
//   The write     is once per row (only while stripe_fee_cents is null), so
//                 the Connect receiver and a ticket opened at the same moment
//                 store the same thing.
//
//   The card     the charge was paid with (MESITA-6798, paid-card.ts) is on
//                 the same answer, so it is stored here too, on its own: a
//                 fee Stripe has not reported yet never holds it back.
//
// recordStripeFee is the one writer. It never throws: the credit it follows
// has already landed and must stay the answer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { STRIPE_FEE_LINE_OF_MESITA } from "./fee.ts";
import { fromStripeAmount } from "./money.ts";
import { cardOfCharge, type PaidCard } from "./paid-card.ts";
import { purchasesByPaymentIntent } from "./purchase-pi.ts";
import { setPurchaseCard, setPurchaseStripeFee } from "./purchases.ts";
import { setPaymentCard, setPaymentStripeFee } from "../bills/pay.ts";

export type StripeFeePayer = "account" | "application";

/** Stripe's fee as a row stores it. */
export type StoredStripeFee = { cents: number; currency: string; payer: StripeFeePayer };

/** How long the fee's Stripe reads may take together when the caller gives
 *  no signal of its own: the fee is a side line, never worth a slow answer. */
export const STRIPE_FEE_READ_MS = 4_000;

/** Stripe's fee from an expanded balance transaction: the sum of every fee
 *  line that is not Mesita's application fee, in the ledger's hundredths.
 *  `payer` is whose balance the transaction is on: the connected account's
 *  charge ('account', the default) or Mesita's ApplicationFee
 *  ('application'). Null when the balance transaction is not expanded or
 *  holds no Stripe fee line. Pure. */
export function stripeFeeOfBalanceTransaction(bt: unknown, payer: StripeFeePayer = "account"): StoredStripeFee | null {
  if (!bt || typeof bt !== "object") return null;
  const tx = bt as Record<string, unknown>;
  if (!Array.isArray(tx.fee_details) || typeof tx.currency !== "string") return null;
  const currency = tx.currency.toLowerCase();
  let amount = 0;
  let stripeLines = 0;
  for (const d of tx.fee_details as Array<Record<string, unknown>>) {
    if (!d || d.type === STRIPE_FEE_LINE_OF_MESITA) continue;
    if (typeof d.amount !== "number" || !Number.isInteger(d.amount) || d.amount < 0) return null;
    if (typeof d.currency === "string" && d.currency.toLowerCase() !== currency) return null;
    if (d.type === "stripe_fee") stripeLines += 1;
    amount += d.amount;
  }
  if (stripeLines === 0) return null;
  return { cents: fromStripeAmount(amount, currency), currency, payer };
}

/** The platform's side of a charge (MESITA-5847): Stripe's fee as the
 *  balance transaction of the charge's ApplicationFee on Mesita's own
 *  account reports it. Pure: `fees` is Stripe's answer to the application
 *  fee list for that charge with `data.balance_transaction` expanded. Null
 *  when there is no such fee or it carries no Stripe fee line. */
export function stripeFeeOfApplicationFees(fees: unknown, charge: string): StoredStripeFee | null {
  if (!fees || typeof fees !== "object") return null;
  const data = (fees as Record<string, unknown>).data;
  if (!Array.isArray(data)) return null;
  for (const f of data as Array<Record<string, unknown>>) {
    if (!f || typeof f !== "object") continue;
    const of = typeof f.charge === "string" ? f.charge : (f.charge as Record<string, unknown> | null)?.id;
    if (of !== charge) continue;
    const fee = stripeFeeOfBalanceTransaction(f.balance_transaction, "application");
    if (fee) return fee;
  }
  return null;
}

/** One charge's fee as each row's part, by price: row i takes the fee up to
 *  its cumulative price, rounded down, less what the rows before it took.
 *  The parts add up to `feeCents` exactly. Pure, and a function of the rows'
 *  order and the fee alone, so two writers agree. */
export function spreadFee(rows: ReadonlyArray<{ id: string; amount_cents: number }>, feeCents: number): Array<{ id: string; cents: number }> {
  const total = rows.reduce((s, r) => s + r.amount_cents, 0);
  let seen = 0;
  let given = 0;
  return rows.map((r) => {
    seen += r.amount_cents;
    const upTo = total > 0 ? Math.floor((feeCents * seen) / total) : 0;
    const cents = upTo - given;
    given = upTo;
    return { id: r.id, cents };
  });
}

type FeeRow = { id: string; amount_cents: number; stripe_fee_cents: number | null; card_last4?: string | null };

/** The rows of one charge and the once-only write, behind a seam the money
 *  tests fake. */
export type StripeFeeStore = {
  /** Every row the PaymentIntent pays, in the refund paths' one order. */
  rows(paymentIntent: string): Promise<FeeRow[]>;
  /** Stores the fee on a row that holds none; a row that holds one is left alone. */
  write(id: string, fee: StoredStripeFee): Promise<void>;
  /** Stores the card on a row that holds none (MESITA-6798). */
  writeCard?(id: string, card: PaidCard): Promise<void>;
};

export function stripeFeeStore(admin: SupabaseClient): StripeFeeStore {
  return {
    rows: (pi) => purchasesByPaymentIntent<FeeRow>(admin, pi, "id, amount_cents, stripe_fee_cents, card_last4"),
    async write(id, fee) {
      const { error } = await setPurchaseStripeFee(admin, id, fee);
      if (error) throw new Error(`purchase_stripe_fee: ${error.message}`);
    },
    async writeCard(id, card) {
      const { error } = await setPurchaseCard(admin, id, card);
      if (error) throw new Error(`purchase_card: ${error.message}`);
    },
  };
}

/** A bill's card charge (MESITA-6656): the wallet_payments row(s) a
 *  PaymentIntent paid, priced at what the charge took (card part + tip), and
 *  the same once-only write on wallet_payments' stripe_fee_* columns. */
export function billStripeFeeStore(admin: SupabaseClient): StripeFeeStore {
  return {
    async rows(pi) {
      const { data, error } = await admin.from("wallet_payments").select("id, card_cents, tip_cents, stripe_fee_cents, card_last4")
        .eq("stripe_payment_intent_id", pi).order("created_at", { ascending: true }).order("id", { ascending: true });
      if (error) throw new Error(`payments_read: ${error.message}`);
      return ((data ?? []) as Array<{ id: string; card_cents: number | null; tip_cents: number | null; stripe_fee_cents: number | null; card_last4: string | null }>)
        .map((r) => ({ id: r.id, amount_cents: Number(r.card_cents ?? 0) + Number(r.tip_cents ?? 0), stripe_fee_cents: r.stripe_fee_cents, card_last4: r.card_last4 }));
    },
    async write(id, fee) {
      const { error } = await setPaymentStripeFee(admin, id, fee);
      if (error) throw new Error(`payment_stripe_fee: ${error.message}`);
    },
    async writeCard(id, card) {
      const { error } = await setPaymentCard(admin, id, card);
      if (error) throw new Error(`payment_card: ${error.message}`);
    },
  };
}

/** The charge's card on each of its rows that names none. A failure is logged
 *  and the fee goes on. */
async function keepCard(store: StripeFeeStore, rows: FeeRow[], charge: Record<string, unknown>, paymentIntent: string): Promise<void> {
  const card = cardOfCharge(charge);
  if (!card || !store.writeCard) return;
  try {
    for (const r of rows) if (!r.card_last4) await store.writeCard(r.id, card);
  } catch (err) {
    console.error("[stripe-fee] card_failed", JSON.stringify({ payment_intent: paymentIntent, error: String(err).slice(0, 200) }));
  }
}

export type StripeFeeOutcome = "recorded" | "already" | "unavailable" | "failed";

/** THE one writer of a purchase's (or a bill payment's) Stripe fee. Reads the PaymentIntent on the
 *  place's account with its charge's balance transaction; when that carries
 *  no Stripe fee line (Mesita pays Stripe), reads the platform's side: the
 *  charge's ApplicationFee on Mesita's account. Stores each row's part.
 *  Idempotent; `unavailable` when Stripe has no fee to report yet on either
 *  side. A failure is logged, never thrown. */
export async function recordStripeFee(
  store: StripeFeeStore,
  stripe: StripeCall,
  args: { paymentIntent: string; account: string; signal?: AbortSignal },
): Promise<StripeFeeOutcome> {
  try {
    const rows = await store.rows(args.paymentIntent);
    if (rows.length === 0) return "unavailable";
    if (rows.every((r) => r.stripe_fee_cents != null && r.card_last4 !== null)) return "already";
    const signal = args.signal ?? AbortSignal.timeout(STRIPE_FEE_READ_MS);
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(args.paymentIntent)}`, { expand: ["latest_charge.balance_transaction"] }, {
      stripeAccount: args.account,
      signal,
    });
    const charge = pi.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge as Record<string, unknown> : null;
    if (!charge) return "unavailable";
    await keepCard(store, rows, charge, args.paymentIntent);
    let fee = stripeFeeOfBalanceTransaction(charge.balance_transaction);
    // MESITA-5847: Mesita pays Stripe on this account, so Stripe's fee is on
    // the platform's side. Only a charge that carried an application fee has
    // one to read; no Stripe-Account header, the fee is Mesita's own object.
    if (!fee && charge.application_fee && typeof charge.id === "string") {
      const fees = await stripe("GET", "application_fees", { charge: charge.id, limit: 1, expand: ["data.balance_transaction"] }, { signal });
      fee = stripeFeeOfApplicationFees(fees, charge.id);
    }
    if (!fee) return "unavailable";
    if (rows.every((r) => r.stripe_fee_cents != null)) return "already";
    for (const part of spreadFee(rows, fee.cents)) {
      await store.write(part.id, { cents: part.cents, currency: fee.currency, payer: fee.payer });
    }
    return "recorded";
  } catch (err) {
    console.error("[stripe-fee] record_failed", JSON.stringify({ payment_intent: args.paymentIntent, error: String(err).slice(0, 200) }));
    return "failed";
  }
}
