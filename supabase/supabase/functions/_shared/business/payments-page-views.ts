// What Business › Payments shows, worked out from what was read
// (payments-page-load.ts). Pure: no reads, no clock.

import { placeFeeBps, saleSplit } from "../wallet/fee.ts";
import { type VoucherCatalogLine, vouchersLeft } from "../wallet/vouchers.ts";

type CreditLimitStep = { step: "credits" | "stripe"; limit_cents: number };
export type CreditLimitView = {
  limit_cents: number | null;
  outstanding_cents: number;
  currency: string;
  tier: "credit_lines";
  next: CreditLimitStep | null;
  fee_bps: number | null;
  fee_line_id: string | null;
};

const CREDIT_LIMIT_TIERS = new Set(["credit_lines"]);

/** MESITA-4732: place_credit_limit_info's jsonb as the Offers page reads it;
 *  null when the place has none (no such place). */
export function creditLimitView(info: unknown, outstandingCents: number, currency: string): CreditLimitView | null {
  if (!info || typeof info !== "object") return null;
  const row = info as { limit_cents?: unknown; currency?: unknown; tier?: unknown; next?: unknown; fee_bps?: unknown; fee_line_id?: unknown };
  const tier = String(row.tier ?? "");
  if (!CREDIT_LIMIT_TIERS.has(tier)) return null;
  const next = row.next && typeof row.next === "object" ? row.next as { step?: unknown; limit_cents?: unknown } : null;
  return {
    limit_cents: row.limit_cents === null || row.limit_cents === undefined ? null : Number(row.limit_cents),
    outstanding_cents: outstandingCents,
    currency: typeof row.currency === "string" && row.currency ? row.currency.toUpperCase() : currency,
    tier: tier as CreditLimitView["tier"],
    next: next && (next.step === "credits" || next.step === "stripe")
      ? { step: next.step, limit_cents: Number(next.limit_cents ?? 0) }
      : null,
    // MESITA-6645: the voucher fee is fee.ts's placeFeeBps (5% for every
    // place, MESITA-6725), never the rate a signed line recorded; null only
    // when the read had no fee at all.
    fee_bps: row.fee_bps === null || row.fee_bps === undefined ? null : placeFeeBps(),
    fee_line_id: typeof row.fee_line_id === "string" ? row.fee_line_id : null,
  };
}

/** Why this place cannot send a balance limit request now, or null when it
 *  can: the first missing step, in requestCreditLine's own guard order (owner,
 *  the Partner account, currency, one request at a time, the rate), so the
 *  page names the step the server would refuse on. Stripe is not one
 *  (MESITA-7407). `supported` is null when the sizes could not be read. */
export function creditLineBlock(i: {
  canEdit: boolean;
  contractSigned: boolean;
  supported: boolean | null;
  pending: boolean;
  /** An approved limit waits for Stripe. */
  approvedWaiting: boolean;
  fxError: string | null;
}): string | null {
  if (!i.canEdit) return "not_owner";
  if (!i.contractSigned) return "needs_contract";
  if (i.supported === false) return "currency_unsupported";
  if (i.pending) return "pending_exists";
  if (i.approvedWaiting) return "approved_waiting";
  return i.fxError;
}

/** MESITA-5695: the catalog lines with how one sale divides: `fee_cents`
 *  (Mesita's) and `place_cents` (the place's), adding up to `price_cents`.
 *  Both null when the place's fee is unknown. Pure. */
export function voucherSplits<K extends string>(
  lines: Record<K, VoucherCatalogLine>,
  feeBps: number | null,
): Record<K, VoucherCatalogLine & { fee_cents: number | null; place_cents: number | null }> {
  const out = {} as Record<K, VoucherCatalogLine & { fee_cents: number | null; place_cents: number | null }>;
  for (const k of Object.keys(lines) as K[]) {
    const split = feeBps === null ? { fee_cents: null, place_cents: null } : saleSplit(lines[k].price_cents, feeBps);
    out[k] = { ...lines[k], ...split };
  }
  return out;
}

/** MESITA-5409: "Signing as <owner name>": the Google profile's name. */
export function signerName(meta: unknown): string | null {
  const m = (meta ?? {}) as { full_name?: unknown; name?: unknown };
  const n = typeof m.full_name === "string" ? m.full_name : typeof m.name === "string" ? m.name : "";
  return n.trim() || null;
}

/** place_credits_balance's jsonb: the credit guests hold here; null when the
 *  place has none. */
export function creditsBalanceView(summary: unknown): { available_cents: number; pending_cents: number } | null {
  const sum = (summary ?? null) as { available_cents?: unknown; pending_cents?: unknown } | null;
  return sum && { available_cents: Number(sum.available_cents ?? 0), pending_cents: Number(sum.pending_cents ?? 0) };
}

/** MESITA-5300: the place's own room, exactly: what is left under its Credits
 *  Limit and how many of each voucher fit (the guest sees words). */
export function stockView(
  limit: CreditLimitView | null,
  catalog: Parameters<typeof vouchersLeft>[1],
): { room_cents: number; left: NonNullable<ReturnType<typeof vouchersLeft>> } | null {
  const left = vouchersLeft(creditRoom(limit), catalog);
  if (!left || limit?.limit_cents == null) return null;
  return { room_cents: Math.max(limit.limit_cents - limit.outstanding_cents, 0), left };
}

/** The Credits Limit as the voucher rules read it. */
export function creditRoom(limit: CreditLimitView | null): { outstandingCents: number; limitCents: number | null } | null {
  return limit && { outstandingCents: limit.outstanding_cents, limitCents: limit.limit_cents };
}

/** Why nothing on credit sells though the vouchers are on, or null.
 *  MESITA-7108: a new owner has not signed. MESITA-7125: the owner signed a
 *  text that asks for a guarantor, who has not. */
export function salesPause(newOwner: boolean, guarantorBlocks: boolean): "new_owner" | "guarantor" | null {
  return newOwner ? "new_owner" : guarantorBlocks ? "guarantor" : null;
}

type CashDueRow = { id: string; cash_cents: number; credit_cents: number; guest_label: string | null; held_at: string | null };

/** The accepted bills waiting for their waiter. */
export function cashDueView(rows: CashDueRow[] | null) {
  return (rows ?? []).map((row) => ({
    attempt_id: row.id,
    cash_cents: row.cash_cents,
    credit_cents: row.credit_cents,
    guest_label: row.guest_label,
    created_at: row.held_at,
  }));
}
