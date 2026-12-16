// The referral commission, its rules (MESITA-7034, MESITA-7132): the numbers,
// the row and purchase shapes, when a purchase is final, what a refund or a
// dispute takes back and the one log line. Pure, no reads or writes: the
// row's writes are commission.ts's, the Stripe reads commission-stripe.ts's,
// what a person is owed commission-ledger.ts's.

import { PARTNER_COMMISSION_PERCENT } from "./code.ts";
import type { PartnerPurchaseKind } from "./admin.ts";

// ── The numbers ────────────────────────────────────────────────────────────

/** PARTNER_COMMISSION_PERCENT of what was paid, in minor units, rounded half
 *  up. 89910 → 44955, 900 → 450, 900000 → 450000. Pure. */
export function commissionCents(paidCents: number): number {
  if (!Number.isSafeInteger(paidCents) || paidCents <= 0) return 0;
  return Math.floor((paidCents * PARTNER_COMMISSION_PERCENT + 50) / 100);
}

// ── The rows ───────────────────────────────────────────────────────────────

/** One commission: the facts only. Where it stands is worked out from them
 *  (partner_commission_standing in SQL, read by commission-ledger.ts). */
export type CommissionRow = {
  id: string;
  partner_id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  purchase_id: string;
  amount_paid_cents: number;
  /** What was earned. Never changes after the row is written. */
  commission_cents: number;
  currency: string;
  livemode: boolean;
  stripe_charge_id: string | null;
  created_at: string;
  /** What a refund or a lost dispute took back of it. Only goes up. */
  taken_back_cents: number;
  /** When the purchase became final. Null: not yet. */
  final_at: string | null;
  /** When Stripe makes the buyer's money available. Null: not read yet. */
  available_on: string | null;
  /** When the dispute now open on the charge began. Null: none is open. */
  disputed_at: string | null;
  /** The last payout that included it. */
  payout_id: string | null;
};

export const COMMISSION_COLUMNS =
  "id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, livemode, stripe_charge_id, created_at, taken_back_cents, final_at, available_on, disputed_at, payout_id";

/** A purchase as the commission reads it: the same shape for both tables. */
export type CommissionPurchase = {
  kind: PartnerPurchaseKind;
  id: string;
  partner_code: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  charge_id: string | null;
  /** The purchase's own status, as read now. */
  status: string;
  /** A place-creation payment's plan_status (none for Premier). */
  plan_status: string | null;
};

/** A premier_refill_purchases row → CommissionPurchase. */
export function fromRefillPurchase(p: {
  id: string;
  partner_code?: string | null;
  livemode: boolean;
  stripe_payment_intent_id: string | null;
  status: string;
}): CommissionPurchase {
  return {
    kind: "premier",
    id: p.id,
    partner_code: p.partner_code ?? null,
    livemode: p.livemode,
    payment_intent_id: p.stripe_payment_intent_id,
    charge_id: null,
    status: p.status,
    plan_status: null,
  };
}

/** A place_creation_payments row → CommissionPurchase. */
export function fromPlaceCreate(p: {
  id: string;
  partner_code?: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  stripe_charge_id: string | null;
  status: string;
  plan_status?: string | null;
}): CommissionPurchase {
  // MESITA-6902: the whole charge earns, the place's own line too (it earned
  // nothing from MESITA-6698 until then).
  return {
    kind: "place_create",
    id: p.id,
    partner_code: p.partner_code ?? null,
    livemode: p.livemode,
    payment_intent_id: p.payment_intent_id,
    charge_id: p.stripe_charge_id,
    status: p.status,
    plan_status: p.plan_status ?? null,
  };
}

/** Where a purchase stands for its commission. Pure.
 *    due   the purchase is final
 *    wait  paid, the thing bought not given yet
 *    void  refunded, refused or never paid: the commission goes back whole
 *  A created place whose plan is still starting (pending) or being refunded
 *  (refund_pending) waits: the plan's part may yet go back to the payer. A
 *  disputed purchase is final: it keeps that word even when Mesita wins, so
 *  what Stripe says of the dispute decides the rest (disputeFacts). */
export type PurchaseStage = "due" | "wait" | "void";
export function purchaseStage(kind: PartnerPurchaseKind, status: string, planStatus: string | null = null): PurchaseStage {
  if (status === "disputed") return "due";
  if (kind === "premier") {
    if (status === "granted") return "due";
    if (status === "open" || status === "paid") return "wait";
    return "void"; // expired, refunded, refund_needed
  }
  if (status === "created") return planStatus === "pending" || planStatus === "refund_pending" ? "wait" : "due";
  if (status === "open" || status === "paid" || status === "creating") return "wait";
  return "void"; // expired, refund_pending, refunded
}

/** What a refund takes back of a commission: 50% of the refunded part of
 *  what the commission was counted on, half up, never more than the
 *  commission. `keptCents`: what the charge keeps now, in the row's
 *  settlement currency. Pure. 89910 paid, 44955 kept → 22478. */
export function refundTakeBackCents(row: Pick<CommissionRow, "amount_paid_cents" | "commission_cents">, keptCents: number): number {
  const refunded = row.amount_paid_cents - Math.max(0, keptCents);
  if (refunded <= 0) return 0;
  if (refunded >= row.amount_paid_cents) return row.commission_cents;
  return Math.min(row.commission_cents, commissionCents(refunded));
}

/** Every dispute on a charge → what it means for the commission: one open
 *  holds it, one lost takes it back whole, one won or closed without a loss
 *  changes nothing. A status Mesita does not know reads open. Pure. */
export type DisputeFacts = { state: "none" | "open" | "lost"; since: string | null };
export function disputeFacts(disputes: Array<Record<string, unknown>>): DisputeFacts {
  if (disputes.some((d) => d.status === "lost")) return { state: "lost", since: null };
  const open = disputes.filter((d) => !["won", "warning_closed", "prevented", "charge_refunded"].includes(String(d.status)));
  if (open.length === 0) return { state: "none", since: null };
  const first = Math.min(...open.map((d) => Number(d.created)));
  return { state: "open", since: new Date(Number.isFinite(first) ? first * 1000 : Date.now()).toISOString() };
}

/** One structured log line per event: `[partner-commission] <event> {json}`. */
export function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "error" = "log"): void {
  console[level](`[partner-commission] ${event}`, JSON.stringify(fields));
}
