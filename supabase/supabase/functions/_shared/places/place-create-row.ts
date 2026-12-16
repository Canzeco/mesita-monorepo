// The paid add's row (MESITA-5180, MESITA-7025 split it out of
// place-create-payment.ts): the products and their prices, the statuses, the
// place_creation_payments row, the store's contract (PlaceCreateDb) and the
// catalog's (PlaceDeps), and the one log line. The machine is described in
// place-create-payment.ts's header.

import type { CreatePlaceOutcome } from "./create-place.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { REFILL_PACK_CENTS } from "../premier/premier-purchase.ts";
import type { StripeState, SyncResult } from "../premier/premier-subscriptions.ts";

export const PLACE_CREATE_CURRENCY = "usd";
/** At most this many open Checkouts per guest (spec review 2). */
export const MAX_OPEN_PER_GUEST = 3;
/** A create runs at most this many times before the row refunds (F9/F10). */
export const CREATE_ATTEMPTS_MAX = 3;
/** A `creating` row older than this is re-claimed by the cron (F9). */
export const STUCK_CREATE_MS = 5 * 60_000;
/** An open row that never got a session expires after this (F3). */
export const SESSIONLESS_MS = 10 * 60_000;
/** How long past its own expires_at a row whose session does not match is
 *  kept open before it is expired (MESITA-6184): Stripe has expired an open
 *  session by then, so nothing can be paid on it. */
export const MISMATCH_GRACE_MS = 60 * 60_000;
/** Refund failures are logged as `refund_failed` from this count on. */
export const REFUND_ALERT_AT = 3;
/** Plan grants that errored are logged as `plan_grant_failed` from this count on. */
export const PLAN_GRANT_ALERT_AT = 3;
/** A paused place (premier_add_days `unlisted`) may be listed again: the
 *  plan waits this long from the payment before its part is refunded
 *  (MESITA-5893). */
export const PLAN_UNLISTED_WAIT_MS = 7 * 24 * 60 * 60_000;

/** 0 the place only · 1 + a year of Premier · 2 a year of Max, read only on
 *  rows bought before MESITA-6696; never offered or accepted again. */
export type PlanTier = 0 | 1 | 2;
const PLAN_TIERS: readonly PlanTier[] = [0, 1];
/** The option the checkout picks first (Genesis H1: Premier is the recommended one). */
const RECOMMENDED_PLAN: PlanTier = 1;

export type PlaceCreateOption = {
  plan: PlanTier;
  place_cents: number;
  plan_cents: number;
  total_cents: number;
  currency: "usd";
  recommended: boolean;
  /** MESITA-6466, `premier_subscriptions` on: Premier renews every year
   *  at `renewal_cents` from `renews_on` (YYYY-MM-DD, UTC) until renewal is
   *  turned off. Absent: a one-time year (or the place only). */
  renews?: true;
  renewal_cents?: number;
  renews_on?: string;
};

/** The parts of one product. Alone, the place at its price. With Premier,
 *  the add is INCLUDED in Premier's yearly price (MESITA-6951, Pato,
 *  2026-12-14: US$20 to add, US$200 to add with Premier): the total is the
 *  yearly price, the place's part stays the add price and the plan's part is
 *  what is left, so the two still add up to the total and a refund of either
 *  part gives back that part. Both prices are Admin › Pricing's, one in every
 *  country (MESITA-6354, MESITA-6388); `pack` absent reads the seed.
 *  A yearly price at or under the add price cannot include it, and the dark
 *  subscription add (`subscription`, MESITA-6466) renews at the full yearly
 *  price: both charge the place plus the plan. */
export function placeCreateParts(
  placeCents: number,
  plan: PlanTier,
  pack: Record<1 | 2, number> = REFILL_PACK_CENTS,
  subscription = false,
): { placeCents: number; planCents: number; totalCents: number } {
  if (plan === 0) return { placeCents, planCents: 0, totalCents: placeCents };
  const included = !subscription && pack[plan] > placeCents;
  const planCents = included ? pack[plan] - placeCents : pack[plan];
  return { placeCents, planCents, totalCents: placeCents + planCents };
}

/** The two products the add-a-place checkout sells (PLAN_TIERS), cheapest
 *  first. With `subscription` (MESITA-6466) Standard is the one picked first
 *  and Premier says when and at what it renews. */
export function placeCreateOptions(
  placeCents: number,
  pack: Record<1 | 2, number> = REFILL_PACK_CENTS,
  subscription?: { nowMs: number },
): PlaceCreateOption[] {
  const recommended: PlanTier = subscription ? 0 : RECOMMENDED_PLAN;
  return PLAN_TIERS.map((plan) => {
    const p = placeCreateParts(placeCents, plan, pack, subscription !== undefined);
    const option: PlaceCreateOption = {
      plan,
      place_cents: p.placeCents,
      plan_cents: p.planCents,
      total_cents: p.totalCents,
      currency: PLACE_CREATE_CURRENCY,
      recommended: plan === recommended,
    };
    if (subscription && plan > 0) {
      option.renews = true;
      option.renewal_cents = p.planCents;
      option.renews_on = renewsOn(subscription.nowMs);
    }
    return option;
  });
}

/** A yearly subscription paid now renews a year from today: "2027-12-09". */
export function renewsOn(nowMs: number): string {
  const d = new Date(nowMs);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

/** How the plan is sold: a one-time year, or (MESITA-6466) a yearly subscription. */
export type PlanMode = "pack" | "subscription";

/** The start body's `plan`: missing is 0; anything but 0 or 1 (Premier) is
 *  null, Max included (MESITA-6696). */
export function parsePlan(raw: unknown): PlanTier | null {
  if (raw === undefined || raw === null) return 0;
  return raw === 0 || raw === 1 ? raw : null;
}

const PLAN_STATUSES = ["none", "pending", "granted", "refund_pending", "refunded", "disputed"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

const PLACE_CREATE_STATUSES = [
  "open",
  "paid",
  "creating",
  "created",
  "refund_pending",
  "refunded",
  "expired",
  "disputed",
] as const;
export type PlaceCreateStatus = (typeof PLACE_CREATE_STATUSES)[number];

export type RefundReason = "create_failed" | "already_exists" | "verdict_failed" | "not_listed";
/** A refund nobody here started: made in Stripe's dashboard (MESITA-5672). */
export const REFUNDED_IN_STRIPE = "refunded_in_stripe";

export type PlaceCreateRow = {
  id: string;
  /** The payer; null for the guest web's anonymous add (MESITA-6612) and for
   *  a row whose guest was deleted (ON DELETE SET NULL). */
  consumer_id: string | null;
  google_place_id: string;
  name: string | null;
  amount_cents: number;
  currency: string;
  livemode: boolean;
  status: PlaceCreateStatus;
  checkout_session_id: string | null;
  payment_intent_id: string | null;
  stripe_charge_id: string | null;
  stripe_refund_id: string | null;
  expires_at: string | null;
  paid_at: string | null;
  claimed_at: string | null;
  create_attempts: number;
  refund_attempts: number;
  refund_reason: string | null;
  refunded_at: string | null;
  place_id: string | null;
  created_at: string;
  /** MESITA-5681: the plan bought with the place, and the two parts of amount_cents. */
  plan_tier: PlanTier;
  /** Null on rows opened before the split: the whole amount is the place's. */
  place_amount_cents: number | null;
  plan_amount_cents: number;
  /** MESITA-5712: the plan's own track once the place exists. */
  plan_status: PlanStatus;
  plan_grant_attempts: number;
  plan_granted_at: string | null;
  plan_refund_code: string | null;
  plan_refund_id: string | null;
  plan_refunded_at: string | null;
  /** MESITA-5752: the partner code the payment used, null without one. With
   *  a code, amount_cents = list_amount_cents − discount_cents, and the two
   *  parts above are the discounted parts Stripe charged. */
  partner_code?: string | null;
  list_amount_cents?: number | null;
  discount_cents?: number;
  /** MESITA-6390: the add flow (funnel_events.flow_id) this payment belongs to. */
  funnel_flow_id?: string | null;
  /** MESITA-6466: how the plan is sold; absent reads `pack`. */
  plan_mode?: PlanMode;
  /** MESITA-6466: the subscription a subscription-mode Checkout made, set when paid. */
  stripe_subscription_id?: string | null;
  /** MESITA-6630: true only for a row the anonymous door opened
   *  (place_create_open p_anonymous); a deleted guest's row stays false. */
  anonymous?: boolean;
};

/** A row whose plan is a yearly Stripe subscription (MESITA-6466). */
export const isSubscriptionRow = (row: Pick<PlaceCreateRow, "plan_mode">): boolean => row.plan_mode === "subscription";

/** One structured log line per event: `[place-create] <event> {json}`. */
export function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "warn" | "error" = "log"): void {
  console[level](`[place-create] ${event}`, JSON.stringify(fields));
}

/** The WHERE of a conditional move: column equalities (null = IS NULL) and
 *  one optional `claimed_at < iso`. `status` is always named. */
export type Where = {
  status: PlaceCreateStatus;
  create_attempts?: number;
  refund_attempts?: number;
  checkout_session_id?: null;
  claimed_before?: string;
  plan_status?: PlanStatus;
  plan_grant_attempts?: number;
};

export type OpenResult =
  | { outcome: "inserted" | "reused"; row: PlaceCreateRow }
  | { outcome: "too_many" };

export interface PlaceCreateDb {
  get(id: string): Promise<PlaceCreateRow | null>;
  /** One conditional UPDATE ... RETURNING; null when the row did not match. */
  move(id: string, where: Where, patch: Partial<PlaceCreateRow>): Promise<PlaceCreateRow | null>;
  /** Rows due for the sweep, oldest first. */
  due(
    status: PlaceCreateStatus,
    livemode: boolean,
    limit: number,
    claimedBefore?: string,
  ): Promise<PlaceCreateRow[]>;
  /** Created rows whose plan is still owed (pending or refund_pending), oldest first. */
  duePlans(livemode: boolean, limit: number): Promise<PlaceCreateRow[]>;
  /** place_create_open: the conditional insert (≤ 3 open, one per place). */
  open(args: OpenArgs): Promise<OpenResult>;
  /** place_create_ip_take: one start from this address; false past the limit. */
  ipTake(ipKey: string, limit: number): Promise<boolean>;
  /** Rows started in the last hour, by status (the cron's decline-rate line). */
  hourStatuses(sinceIso: string, livemode: boolean): Promise<PlaceCreateStatus[]>;
  /** MESITA-5768: the partner commission's step for a row that carries a
   *  code, as the row now stands (commissionStep: record it and keep its facts).
   *  Never throws. Absent (the tests' stores): no commission. */
  partnerCommission?(stripe: StripeCall, row: PlaceCreateRow): Promise<void>;
  /** MESITA-6390: ties a payment row to its add flow, once (a row that has
   *  one keeps it). Absent (the tests' stores): no funnel. */
  setFlow?(id: string, flowId: string): Promise<void>;
}

export type OpenArgs = {
  /** null: an anonymous add (MESITA-6612), place only; place_create_open
   *  then caps nothing per guest (the address limit still applies). */
  consumerId: string | null;
  googlePlaceId: string;
  name: string | null;
  /** The total charged: placeCents + planCents. */
  amountCents: number;
  livemode: boolean;
  planTier: PlanTier;
  /** The parts as charged (discounted when a partner code applies). */
  placeCents: number;
  planCents: number;
  /** MESITA-5752: the code, the list total and the discount; none without a code. */
  partnerCode?: string | null;
  listCents?: number | null;
  discountCents?: number;
  /** MESITA-6466: absent or `pack` calls place_create_open exactly as before. */
  planMode?: PlanMode;
  /** MESITA-6630: true only from the anonymous door (consumerId null); marks
   *  the row anonymous. Absent: the call is exactly as before. */
  anonymous?: true;
};

/** The row's partner commission step, when it carries a code (MESITA-5768).
 *  Never throws: the cron records or retries what fails here. */
export async function stepCommission(db: PlaceCreateDb, stripe: StripeCall, row: PlaceCreateRow | null): Promise<void> {
  if (!row?.partner_code || !db.partnerCommission) return;
  try {
    await db.partnerCommission(stripe, row);
  } catch (err) {
    logEvent("commission_step_failed", { row_id: row.id, error: String(err) }, "error");
  }
}

// ── The place side ───────────────────────────────────────────────────────

export type FoundPlace = {
  id: string;
  slug: string;
  creation_payment_id: string | null;
  /** The place's state; a place Mesita does not list (paused, archived) refunds as `not_listed` (MESITA-6182). Absent reads as listed. */
  state?: string;
};

/** What the create needs from the catalog; stubbed in tests. */
export type PlaceDeps = {
  /** The place that owns this google_place_id, with the payment that made it. */
  findPlace(googlePlaceId: string): Promise<FoundPlace | null>;
  /** The payment that made a held place, when the create found it under
   *  another Google ID than the paid one (MESITA-7107). */
  paymentOf?(placeId: string): Promise<string | null>;
  /** The shared create core, stamping `creation_payment_id`. */
  createPlace(googlePlaceId: string, rowId: string): Promise<CreatePlaceOutcome>;
  /** id → slug, for the return screen. */
  placeSlug(placeId: string): Promise<string | null>;
  /** True while the place's first build runs (MESITA-6926): the return
   *  screen waits, then opens it. Absent reads as built. */
  placeBuilding?(placeId: string): Promise<boolean>;
  /** premier_add_days(place, tier, days, 'purchase', by, requestId): a
   *  replayed request id answers ok without writing again. */
  addPlanDays(args: { placeId: string; tier: 1 | 2; days: number; by: string; requestId: string }): Promise<PlanGrantResult>;
  /** Do the days of this request id stand at the place (a
   *  place_manual_premier row with it)? Asked before a plan's refund, so a
   *  grant that landed after a refusal is never refunded too (MESITA-5893).
   *  Absent: never asked. */
  planDaysStand?(placeId: string, requestId: string): Promise<boolean>;
  /** MESITA-6466: premier_subscription_sync through premier-subscriptions.ts
   *  (the one writer), with adopt: writes the place's premier_subscriptions
   *  row under `rowId` (the payment row's id), or rewrites it when it is
   *  there. Absent: a subscription row's plan stays pending. */
  syncSubscription?(rowId: string, state: StripeState): Promise<SyncResult>;
};

export type PlanGrantResult = { result: "ok"; replayed: boolean } | { result: "refused"; code: string };

export const nowIso = () => new Date().toISOString();
