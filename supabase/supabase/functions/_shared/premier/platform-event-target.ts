// The row a platform event names (MESITA-5672): a Checkout session's or a
// charge's, in the place_create or premier_refill ledger. Split from
// platform-events.ts (MESITA-7048).

import { isUuid } from "../places/place-id.ts";
import { placeCreateByPaymentIntent } from "../places/place-create-store.ts";
import type { PlaceCreateRow } from "../places/place-create-row.ts";
import { readRefillPurchase, type RefillPurchase } from "./refill-purchase-rows.ts";
import type { PlatformDeps } from "./platform-event-deps.ts";

// ── The row an event names ─────────────────────────────────────────────────

export type Target =
  | { kind: "place_create"; row: PlaceCreateRow }
  | { kind: "premier_refill"; purchase: RefillPurchase };

export function metadataOf(obj: Record<string, unknown>): Record<string, unknown> {
  return (obj.metadata ?? {}) as Record<string, unknown>;
}

export function paymentIntentOf(obj: Record<string, unknown>): string | null {
  const pi = obj.payment_intent;
  if (typeof pi === "string") return pi || null;
  if (pi && typeof pi === "object") return String((pi as { id?: unknown }).id ?? "") || null;
  return null;
}

/** The row a Checkout session's metadata names; null for any other kind. */
export async function targetOfSession(deps: PlatformDeps, meta: Record<string, unknown>): Promise<Target | "unknown_row" | null> {
  if (meta.mesita_kind === "place_create") {
    const row = isUuid(meta.row_id) ? await deps.placeDb.get(meta.row_id) : null;
    return row ? { kind: "place_create", row } : "unknown_row";
  }
  if (meta.mesita_kind === "premier_refill") {
    const purchase = isUuid(meta.purchase_id) ? await readRefillPurchase(deps.admin, { id: meta.purchase_id }) : null;
    return purchase ? { kind: "premier_refill", purchase } : "unknown_row";
  }
  return null;
}

/** The row a charge paid. A charge carries its PaymentIntent's metadata, so
 *  the kind and the row id are read there; a dispute carries none, so its
 *  PaymentIntent finds the row in either ledger. A charge of another
 *  mesita_kind is never looked up; a row whose stored PaymentIntent is not
 *  the charge's is not this charge's row. */
export async function targetOfCharge(deps: PlatformDeps, meta: Record<string, unknown>, pi: string | null): Promise<Target | null> {
  const kind = typeof meta.mesita_kind === "string" && meta.mesita_kind ? meta.mesita_kind : null;
  if (kind && kind !== "place_create" && kind !== "premier_refill") return null;
  if (kind !== "premier_refill") {
    const row = isUuid(meta.row_id)
      ? await deps.placeDb.get(meta.row_id)
      : pi
      ? await placeCreateByPaymentIntent(deps.admin, pi)
      : null;
    if (row && (!pi || !row.payment_intent_id || row.payment_intent_id === pi)) return { kind: "place_create", row };
    if (kind) return null;
  }
  const purchase = isUuid(meta.purchase_id)
    ? await readRefillPurchase(deps.admin, { id: meta.purchase_id })
    : pi
    ? await readRefillPurchase(deps.admin, { paymentIntent: pi })
    : null;
  if (purchase && (!pi || !purchase.stripe_payment_intent_id || purchase.stripe_payment_intent_id === pi)) {
    return { kind: "premier_refill", purchase };
  }
  return null;
}

export function idOf(target: Target): Record<string, string> {
  return target.kind === "place_create" ? { row_id: target.row.id } : { purchase_id: target.purchase.id };
}
