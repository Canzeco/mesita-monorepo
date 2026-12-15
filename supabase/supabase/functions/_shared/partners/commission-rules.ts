// The partner's commission, its rules (MESITA-7034, split from commission.ts):
// the numbers, the row and purchase shapes, where a purchase stands, the
// take-back arithmetic and the one log line. Pure, no reads or writes; the
// money moves are commission.ts's, the Stripe reads commission-stripe.ts's,
// the cron's sweep commission-sweep.ts's.

import { StripeError } from "../integrations/stripe/stripe.ts";
import { PARTNER_COMMISSION_PERCENT } from "./code.ts";
import type { PartnerCommissionStatus, PartnerPurchaseKind } from "./admin.ts";

// ── The numbers ────────────────────────────────────────────────────────────

/** PARTNER_COMMISSION_PERCENT of what was paid, in minor units, rounded half
 *  up. 89910 → 44955, 900 → 450, 900000 → 450000. Pure. */
export function commissionCents(paidCents: number): number {
  if (!Number.isSafeInteger(paidCents) || paidCents <= 0) return 0;
  return Math.floor((paidCents * PARTNER_COMMISSION_PERCENT + 50) / 100);
}

/** A commission's transfer_group: one transfer per commission row, found by
 *  it before any new transfer is asked for. */
export const transferKey = (commissionId: string) => `partner-commission-${commissionId}`;

/** The Stripe idempotency key of a commission's transfer request
 *  (MESITA-5935): the row, the destination account and the amount. A
 *  partner whose Stripe account changed, or a commission restated before its
 *  transfer, asks under a new key, so Stripe never answers idempotency_error
 *  for the old parameters' 24 hours. Two transfers for one row are still
 *  impossible: the transfer is made under the row's lease, after the
 *  transfer_group lookup finds any transfer already made. */
export const transferIdempotencyKey = (commissionId: string, destination: string, cents: number) =>
  `partner-commission-${commissionId}-${destination}-${cents}`;

// ── The rows ───────────────────────────────────────────────────────────────

export type CommissionRow = {
  id: string;
  partner_id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  purchase_id: string;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  livemode: boolean;
  stripe_charge_id: string | null;
  stripe_transfer_id: string | null;
  status: PartnerCommissionStatus;
  created_at: string;
  /** MESITA-5786: what a refund or a dispute took back of this commission,
   *  and how (reversed on Stripe, or owed and recovered from later ones). */
  taken_back_cents: number;
  reversed_cents: number;
  owed_back_cents: number;
  recovered_cents: number;
  /** The debt taken out of this commission before its transfer; null until
   *  its transfer is first tried. */
  netted_cents: number | null;
  working_until: string | null;
  /** When the take-back first settled in full (reversed or owed back);
   *  written once (MESITA-5935). */
  reversed_at?: string | null;
};

export const COMMISSION_COLUMNS =
  "id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, livemode, stripe_charge_id, stripe_transfer_id, status, created_at, taken_back_cents, reversed_cents, owed_back_cents, recovered_cents, netted_cents, working_until, reversed_at";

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
 *    due   the purchase is final: the transfer is made
 *    wait  paid, the thing bought not given yet: record, do not transfer
 *    void  refunded, refused, disputed or never paid: nothing is due
 *  A created place whose plan is still starting (pending) or being refunded
 *  (refund_pending) waits: the plan's part may yet go back to the payer. */
export type PurchaseStage = "due" | "wait" | "void";
export function purchaseStage(kind: PartnerPurchaseKind, status: string, planStatus: string | null = null): PurchaseStage {
  if (kind === "premier") {
    if (status === "granted") return "due";
    if (status === "open" || status === "paid") return "wait";
    return "void"; // expired, refunded, refund_needed, disputed
  }
  if (status === "created") {
    if (planStatus === "pending" || planStatus === "refund_pending") return "wait";
    if (planStatus === "disputed") return "void";
    return "due"; // none, granted, refunded (the kept part)
  }
  if (status === "open" || status === "paid" || status === "creating") return "wait";
  return "void"; // expired, refund_pending, refunded, disputed
}

/** One structured log line per event: `[partner-commission] <event> {json}`. */
export function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "error" = "log"): void {
  console[level](`[partner-commission] ${event}`, JSON.stringify(fields));
}

/** The take-back split of a commission restated to `commissionCents`
 *  (MESITA-5950): taken_back_cents never above the new commission, and
 *  reversed, owed back and recovered never above what is left under it, so
 *  the write keeps partner_commissions_clawback_chk. Pure. */
export function clampTakeBack(
  row: Pick<CommissionRow, "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents">,
  commissionCents: number,
): Pick<CommissionRow, "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents"> {
  const taken = Math.max(0, Math.min(row.taken_back_cents ?? 0, commissionCents));
  const reversed = Math.max(0, Math.min(row.reversed_cents ?? 0, taken));
  const owed = Math.max(0, Math.min(row.owed_back_cents ?? 0, taken - reversed));
  const recovered = Math.max(0, Math.min(row.recovered_cents ?? 0, owed));
  return { taken_back_cents: taken, reversed_cents: reversed, owed_back_cents: owed, recovered_cents: recovered };
}

export type PartnerAccount = {
  id: string;
  stripe_account_id: string | null;
  stripe_livemode: boolean;
  payouts_ready: boolean;
  deactivated_at: string | null;
};

/** Why a partner cannot receive this commission now, or null when it can. Pure. */
export function partnerNotReady(partner: PartnerAccount | null, livemode: boolean): string | null {
  if (!partner) return "no_partner";
  if (partner.deactivated_at) return "partner_deactivated";
  if (!partner.stripe_account_id || partner.stripe_livemode !== livemode) return "no_account";
  if (!partner.payouts_ready) return "payouts_not_ready";
  return null;
}

/** What the commission's transfer moves: the commission less the debt taken
 *  out of it, never negative. Pure. */
export function transferCents(row: Pick<CommissionRow, "commission_cents" | "netted_cents">): number {
  return Math.max(0, row.commission_cents - (row.netted_cents ?? 0));
}

export type TakeBackWhy = "refund" | "dispute";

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

/** The status a commission's numbers give (partner_commission_status_after
 *  in SQL, the same rule). Pure. */
export function statusAfter(
  row: Pick<CommissionRow, "status" | "commission_cents" | "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents">,
): PartnerCommissionStatus {
  if (row.status !== "transferred" && row.status !== "owed_back" && row.status !== "reversed") return row.status;
  // Not settled yet (a Stripe failure the cron retries): it keeps its status.
  if (row.reversed_cents + row.owed_back_cents < row.taken_back_cents) return row.status;
  if (row.taken_back_cents < row.commission_cents || row.commission_cents === 0) return "transferred";
  return row.owed_back_cents > row.recovered_cents ? "owed_back" : "reversed";
}

/** The Stripe idempotency key of the reversal that brings a commission's
 *  taken-back total to `takenBackCents`: the same event twice asks once. */
export const reverseKey = (commissionId: string, takenBackCents: number) => `partner-commission-reverse-${commissionId}-${takenBackCents}`;

/** The Stripe error codes that say the partner's balance does not cover a
 *  transfer reversal (MESITA-5950): `balance_insufficient`, Stripe's error
 *  code for a transfer or payout the account's available balance cannot
 *  cover, and `insufficient_funds`, the same refusal in its other shape. */
export const BALANCE_REFUSAL_CODES: ReadonlySet<string> = new Set(["balance_insufficient", "insufficient_funds"]);

/** Stripe's refusal of a transfer reversal for the partner's balance, and
 *  nothing else (MESITA-5950). What is refused is owed back and comes off
 *  the partner's next commissions, Pato's rule (Genesis I3, point 20). Any
 *  other answer (a 400 for a request of ours Stripe will not take, a 5xx, a
 *  429, a network failure) is not the partner's debt: it is logged at error
 *  level (reversal_rejected / reversal_failed), the row keeps its take-back
 *  unsettled, and the sweep retries it every run. */
export function isBalanceRefusal(err: unknown): boolean {
  return err instanceof StripeError && BALANCE_REFUSAL_CODES.has(err.code);
}
