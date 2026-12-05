// Stripe's own processing fee on a voucher charge (MESITA-5603).
//
// The admin console's voucher ticket shows it, and Mesita's net beside it.
// The number is the one Stripe reported: the fee lines of the charge's
// balance transaction on the place's connected account. It is never worked
// out from a rate. A charge whose balance transaction is not there yet, or
// carries no Stripe fee line, stores nothing, and the ticket reads
// "not recorded".
//
//   What counts   every fee line of the balance transaction but Mesita's own
//                 application fee: Stripe's fee and the tax on it.
//   Who paid      a Stripe fee line on the connected account's balance
//                 transaction means Stripe took it from the place ('account').
//                 When Mesita is the fee payer (fee.ts FEE_PAYER, the accounts
//                 of MESITA-5077), Stripe bills the platform and the charge
//                 carries no such line: nothing is stored until a reader for
//                 the platform's side exists.
//   A basket      is several rows on one charge (MESITA-3841): the fee is
//                 spread over them by price, in the one order every refund
//                 spreads over, so the parts add up to Stripe's number.
//   The write     is once per row (only while stripe_fee_cents is null), so
//                 the Connect receiver and a ticket opened at the same moment
//                 store the same thing.
//
// recordStripeFee is the one writer. It never throws: the credit it follows
// has already landed and must stay the answer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { STRIPE_FEE_LINE_OF_MESITA } from "./fee.ts";
import { fromStripeAmount } from "./money.ts";
import { purchasesByPaymentIntent } from "./purchase-pi.ts";
import { setPurchaseStripeFee } from "./purchases.ts";

export type StripeFeePayer = "account" | "application";

/** Stripe's fee as a row stores it. */
export type StoredStripeFee = { cents: number; currency: string; payer: StripeFeePayer };

/** Stripe's fee on a charge from its expanded balance transaction: the sum
 *  of every fee line that is not Mesita's application fee, in the ledger's
 *  hundredths. Null when the balance transaction is not expanded or holds no
 *  Stripe fee line. Pure. */
export function stripeFeeOfBalanceTransaction(bt: unknown): StoredStripeFee | null {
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
  return { cents: fromStripeAmount(amount, currency), currency, payer: "account" };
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

type FeeRow = { id: string; amount_cents: number; stripe_fee_cents: number | null };

/** The rows of one charge and the once-only write, behind a seam the money
 *  tests fake. */
export type StripeFeeStore = {
  /** Every row the PaymentIntent pays, in the refund paths' one order. */
  rows(paymentIntent: string): Promise<FeeRow[]>;
  /** Stores the fee on a row that holds none; a row that holds one is left alone. */
  write(id: string, fee: StoredStripeFee): Promise<void>;
};

export function stripeFeeStore(admin: SupabaseClient): StripeFeeStore {
  return {
    rows: (pi) => purchasesByPaymentIntent<FeeRow>(admin, pi, "id, amount_cents, stripe_fee_cents"),
    async write(id, fee) {
      const { error } = await setPurchaseStripeFee(admin, id, fee);
      if (error) throw new Error(`purchase_stripe_fee: ${error.message}`);
    },
  };
}

export type StripeFeeOutcome = "recorded" | "already" | "unavailable" | "failed";

/** THE one writer of a purchase's Stripe fee. Reads the PaymentIntent on the
 *  place's account with its charge's balance transaction and stores each
 *  row's part. Idempotent; `unavailable` when Stripe has no fee to report
 *  yet. A failure is logged, never thrown. */
export async function recordStripeFee(
  store: StripeFeeStore,
  stripe: StripeCall,
  args: { paymentIntent: string; account: string; signal?: AbortSignal },
): Promise<StripeFeeOutcome> {
  try {
    const rows = await store.rows(args.paymentIntent);
    if (rows.length === 0) return "unavailable";
    if (rows.every((r) => r.stripe_fee_cents != null)) return "already";
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(args.paymentIntent)}`, { expand: ["latest_charge.balance_transaction"] }, {
      stripeAccount: args.account,
      signal: args.signal,
    });
    const charge = pi.latest_charge;
    const fee = charge && typeof charge === "object" ? stripeFeeOfBalanceTransaction((charge as Record<string, unknown>).balance_transaction) : null;
    if (!fee) return "unavailable";
    for (const part of spreadFee(rows, fee.cents)) {
      await store.write(part.id, { cents: part.cents, currency: fee.currency, payer: fee.payer });
    }
    return "recorded";
  } catch (err) {
    console.error("[stripe-fee] record_failed", JSON.stringify({ payment_intent: args.paymentIntent, error: String(err).slice(0, 200) }));
    return "failed";
  }
}
