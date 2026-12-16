// The referral commission, what Stripe says (MESITA-7034, MESITA-7132): the
// charge a purchase was paid by, when its money is available, and the
// disputes on it. Reads only.

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount } from "../wallet/money.ts";
import type { CommissionPurchase } from "./commission-rules.ts";

/** What a charge put in Mesita's balance and kept: `amountCents` in the
 *  ledger's hundredths, in `currency`, the charge's settlement currency. */
export type ChargeFacts = {
  chargeId: string;
  amountCents: number;
  currency: string;
  /** When Stripe makes the money available to Mesita. */
  availableOn: string;
  /** Whether anyone ever disputed it. */
  disputed: boolean;
};

/** A charge (its balance_transaction expanded) → ChargeFacts. The amount is
 *  the balance transaction's gross, less the part refunded, pro rata in the
 *  settlement currency. Every line of the charge earns: an add's place line
 *  and its Premier line alike (MESITA-6902). The gross, never the net:
 *  Stripe's fee comes out of Mesita's half. Throws when the charge is not
 *  paid or has no balance transaction yet (the cron tries again). Pure. */
export function factsOfCharge(ch: Record<string, unknown>): ChargeFacts {
  const chargeId = typeof ch.id === "string" ? ch.id : "";
  if (!chargeId || ch.paid !== true || ch.status !== "succeeded") throw new Error(`charge ${chargeId} is not paid`);
  const charged = Number(ch.amount_captured ?? ch.amount);
  const refunded = Number(ch.amount_refunded ?? 0);
  if (!Number.isSafeInteger(charged) || charged <= 0 || !Number.isSafeInteger(refunded)) throw new Error(`charge ${chargeId}: no amount`);
  const bt = ch.balance_transaction;
  if (!bt || typeof bt !== "object") throw new Error(`charge ${chargeId}: no balance transaction yet`);
  const btAmount = Number((bt as Record<string, unknown>).amount);
  const currency = String((bt as Record<string, unknown>).currency ?? "").toLowerCase();
  const available = Number((bt as Record<string, unknown>).available_on);
  if (!Number.isSafeInteger(btAmount) || btAmount <= 0 || !/^[a-z]{3}$/.test(currency) || !Number.isSafeInteger(available) || available <= 0) {
    throw new Error(`charge ${chargeId}: balance transaction ${btAmount} ${currency}, available_on ${available}`);
  }
  const settled = fromStripeAmount(btAmount, currency);
  const earning = Math.max(0, charged - refunded);
  const kept = earning >= charged ? settled : earning <= 0 ? 0 : Math.round((settled * earning) / charged);
  return { chargeId, amountCents: kept, currency, availableOn: new Date(available * 1000).toISOString(), disputed: ch.disputed === true };
}

const EXPAND_BALANCE = { expand: ["balance_transaction"] };

/** One charge, as Stripe says it now. */
export async function readCharge(stripe: StripeCall, chargeId: string): Promise<ChargeFacts> {
  return factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(chargeId)}`, EXPAND_BALANCE));
}

/** The charge that paid the purchase, as Stripe says it now. Throws when
 *  Stripe does not say paid. */
export async function chargeFacts(stripe: StripeCall, p: CommissionPurchase): Promise<ChargeFacts> {
  if (p.payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(p.payment_intent_id)}`, {
      expand: ["latest_charge.balance_transaction"],
    });
    if (pi.status !== "succeeded") throw new Error(`payment_intent ${p.payment_intent_id} is ${String(pi.status)}`);
    const latest = pi.latest_charge;
    if (latest && typeof latest === "object") return factsOfCharge(latest as Record<string, unknown>);
    const chargeId = typeof latest === "string" ? latest : p.charge_id;
    if (!chargeId) throw new Error(`payment_intent ${p.payment_intent_id}: no charge`);
    return await readCharge(stripe, chargeId);
  }
  if (p.charge_id) return await readCharge(stripe, p.charge_id);
  throw new Error("no payment to read");
}

/** Every dispute ever opened on a charge. */
export async function readDisputes(stripe: StripeCall, chargeId: string): Promise<Array<Record<string, unknown>>> {
  const list = await stripe("GET", "disputes", { charge: chargeId, limit: 100 });
  return Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
}
