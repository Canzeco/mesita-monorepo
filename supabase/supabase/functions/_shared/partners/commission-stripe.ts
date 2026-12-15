// The partner's commission, what Stripe says (MESITA-7034, split from
// commission.ts): the charge a purchase was paid by, a transfer already made
// for a row, and the one transfer request. The rows' writes are
// commission.ts's.

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount, toStripeAmount } from "../wallet/money.ts";
import { type CommissionPurchase, type CommissionRow, transferCents, transferIdempotencyKey, transferKey } from "./commission-rules.ts";

// ── What Stripe charged ────────────────────────────────────────────────────

/** What a charge put in Mesita's balance and kept: `amountCents` in the
 *  ledger's hundredths, in `currency`, the charge's settlement currency. */
type ChargeFacts = { chargeId: string; amountCents: number; currency: string };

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
  if (!Number.isSafeInteger(btAmount) || btAmount <= 0 || !/^[a-z]{3}$/.test(currency)) {
    throw new Error(`charge ${chargeId}: balance transaction ${btAmount} ${currency}`);
  }
  const settled = fromStripeAmount(btAmount, currency);
  const earning = Math.max(0, charged - refunded);
  const kept = earning >= charged ? settled : earning <= 0 ? 0 : Math.round((settled * earning) / charged);
  return { chargeId, amountCents: kept, currency };
}

export const EXPAND_BALANCE = { expand: ["balance_transaction"] };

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
    return factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(chargeId)}`, EXPAND_BALANCE));
  }
  if (p.charge_id) return factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(p.charge_id)}`, EXPAND_BALANCE));
  throw new Error("no payment to read");
}

/** The transfer Stripe already holds for this commission (a run whose row
 *  write failed), found by its transfer_group, or null. */
export async function findTransfer(stripe: StripeCall, row: CommissionRow): Promise<Record<string, unknown> | null> {
  const list = await stripe("GET", "transfers", { transfer_group: transferKey(row.id), limit: 10 });
  const data = Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
  return data.find((t) => (t.metadata as Record<string, unknown> | undefined)?.commission_id === row.id) ?? null;
}

/** The one transfer of a commission row, from Mesita's balance to the
 *  partner's account, drawn on the row's charge: the commission less the
 *  debt netted out of it (transferCents). */
export function postTransfer(stripe: StripeCall, row: CommissionRow, destination: string): Promise<Record<string, unknown>> {
  return stripe("POST", "transfers", {
    amount: toStripeAmount(transferCents(row), row.currency),
    currency: row.currency,
    destination,
    source_transaction: row.stripe_charge_id,
    transfer_group: transferKey(row.id),
    description: `Mesita partner commission · ${row.code}`,
    metadata: {
      mesita_kind: "partner_commission",
      commission_id: row.id,
      partner_id: row.partner_id,
      code: row.code,
      purchase_kind: row.purchase_kind,
      purchase_id: row.purchase_id,
      commission_cents: String(row.commission_cents),
      netted_cents: String(row.netted_cents ?? 0),
    },
  }, { idempotencyKey: transferIdempotencyKey(row.id, destination, transferCents(row)) });
}
