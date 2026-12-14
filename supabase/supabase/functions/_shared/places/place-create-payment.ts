// Paid place adds (MESITA-5180, Pato 2026-11-29: "it costs one dollar to
// create or add new place"). The ONE owner of place_creation_payments state:
// every move is one conditional UPDATE ... RETURNING through `PlaceCreateDb`,
// so two runners (Checkout's return in consumer-place-create-get, and
// cron-place-creates-sync) racing on one row move it once.
//
//   open ──Stripe paid──► paid ──claim──► creating ──ok──► created
//    │                     ▲                 │ temporary error, attempts < 3
//    │                     └─────────────────┘
//    │                                       └ final error / 3rd attempt ──► refund_pending ──► refunded
//    ├─ no session after 10 min · Stripe expired · cancel ──► expired      (refund_pending ──► disputed)
//    └─ cancel, but the session completed ──► paid
//
// The profile is created only from a paid row, by the shared create core
// (create-place.ts) with this row's id stamped on `places.creation_payment_id`,
// so a retried create that finds its own place moves to created instead of
// refunding (F1); a place another create made meanwhile refunds in full and
// opens that place. Three runners move a row: Stripe's webhook on Mesita's
// own account (webhook-stripe-platform-event, MESITA-5672), the return poll
// and the 5-minute cron. Each reads the session from Stripe and trusts only
// a session whose id, metadata row id, guest, amount, currency and mode all
// match the row; the webhook's payload only names the row. A refund or a
// dispute made in Stripe stamps a paid or created row (stampFromStripe).
//
// Paid adds never write place_open_events or place_creation_attempts, so the
// free path's monthly cap counts only free creates (M2). No door has a daily
// add limit (MESITA-6299, MESITA-6309): the guest pays for each paid add.
//
// Three products, one payment (MESITA-5712, Genesis H1; behind the
// `genesis_premier_plans` flag): the place only, the place + a year of
// Premier Pro, the place + a year of Premier Max. The server prices both
// parts (the place from Configurations › Creation, the plan from
// REFILL_PACK_CENTS) and the row stores them; one Checkout carries one line
// per part. Once the row is `created`, its plan moves on its own track:
//
//   plan_status none ──created with a plan──► pending ──premier_add_days ok──► granted
//                                               │ error: stays pending, retried by every runner
//                                               │ unlisted (the place is paused): stays pending,
//                                               │   retried for PLAN_UNLISTED_WAIT_MS from payment
//                                               └ refused ──► refund_pending ──► refunded (the plan's part)
//                                                               │         └──► disputed
//                                                               └ the days stand after all ──► granted
//
// premier_add_days writes the days with request_id `place_create:<row id>`,
// so however many runners get there (the webhook, the poll, the cron) they
// land once. A create that fails refunds the whole payment, plan included,
// and never reaches the plan; a plan that cannot start never refunds the
// place.
//
// Premier as a subscription at add (MESITA-6466, pricing plan step 3; behind
// the `premier_subscriptions` flag, off): Standard / Pro / Max is shown at
// every add, Standard first. Pro or Max is ONE Checkout in mode
// `subscription`: the one-time Standard line plus the yearly Pro or Max
// line, charged together now (no trial). The row is `plan_mode
// subscription`; Stripe's subscription id lands on it when it is paid. The
// machine above is the same; only the plan's track differs once the place is
// created:
//
//   plan_status pending ──subscription's place_id → the place, then
//                         premier_subscription_sync (adopt, id = this row's)──► granted
//                 │ error: stays pending, retried by every runner
//                 └ the place already has Premier ──► refund_pending ──► refunded
//                     (the subscription is cancelled, the plan's part refunded)
//
// Every refund of a subscription row (the whole payment or the plan's part)
// cancels the subscription first, so a refunded add never renews.
//
// A partner code works on every add (MESITA-6577, Pato 2026-12-11: "Referral
// only works when buying the place, adding the place, not when upgrading
// subscription of a place that has already being added"): Standard, Pro and
// Max at add take it; an upgrade or renewal of a place already added refuses
// it (premier/subscription-checkout.ts, `partner_codes_off`). On a
// subscription add the 20% comes off the FIRST invoice only: the lines stay at
// their list prices (the yearly line is the plan's own recurring price) and a
// `duration: once` coupon for the discount, made for this row alone
// (couponKey), rides on the Checkout. Stripe then charges list − discount now
// and renews at the full yearly price. The row stores the discounted parts as
// a pack row does (discountedLines), so a refund of the plan's part gives back
// what was paid for it, and the partner's 50% reads the first invoice's
// PaymentIntent (payment_intent_id), never a renewal.
//
// A payment made with a partner code owes its partner a commission
// (MESITA-5768, _shared/partners/commission.ts): recorded when the row is
// paid, transferred once the place is created, void when the payment refunds
// because the create could not happen. Each step goes through
// PlaceCreateDb.partnerCommission and never stops the row's own move.
//
// ANONYMOUS ROWS (MESITA-6612, Pato 2026-12-10: "No ocupas reclamar el
// negocio para agregarlo"): the guest web's Add a place pays with no sign-in
// (consumer-place-create-anonymous-start). Its row has consumer_id null and
// sells the place only: no plan, no partner code, no add flow, no Stripe
// Customer. The Checkout's metadata then names no payer (consumer_id and
// payer_id are left out) and the session check reads an absent consumer_id
// as the row's null. Everything else (the price, the lines, the moves, the
// create and the refunds) is the signed row's. The place is made with no
// owner and is claimed later like any other place. The row is marked
// `anonymous` (MESITA-6630, set only by this door through place_create_open
// p_anonymous), so a deleted guest's row (consumer_id SET NULL) never reads as
// one; consumer-place-create-anonymous-get serves only marked rows.

import { type PlatformPrices, platformPricesFrom, premierPackCentsFor } from "../pricing/platform-prices.ts";
import { type CatalogPrice, type CatalogRead, keyNotConfigured, planCheckoutMetadata } from "../pricing/stripe-catalog.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHECKOUT_TTL_SEC } from "../premier/boost.ts";
import { toStripeAmount } from "../wallet/money.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  createMinimalPlace,
  type CreatePlaceOutcome,
  existingFromDuplicate,
  findPlaceByGooglePlaceId,
} from "./create-place.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isPlaceBuilding, isPlaceOpenable } from "./place-state.ts";
import { REFILL_PACK_CENTS, REFILL_PACK_DAYS, refillLabel, refillPerk } from "../premier/premier-purchase.ts";
import { MIN_CHARGE_CENTS } from "../wallet/money.ts";
import {
  discountedLines,
  partnerAnswerFields,
  startCodeRefusal,
  partnerCodeSent,
  partnerPrice,
  type StartPartnerCode,
} from "../partners/code.ts";
import { commissionStep, fromPlaceCreate } from "../partners/commission.ts";
import { type AddStep, flowDoor, recordStep, supabaseFunnel } from "./add-funnel.ts";
import { PREMIER_SUBSCRIPTION_KIND, subscriptionLine } from "../premier/subscription-checkout.ts";
import { idOfField, stateOf } from "../premier/subscription-events.ts";
import { resumeOtherCollection } from "../premier/keep-collection.ts";
import { type StripeState, subscriptionEventStore, type SyncResult } from "../premier/premier-subscriptions.ts";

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
export const PLAN_TIERS: readonly PlanTier[] = [0, 1];
/** The option the checkout picks first (Genesis H1: Pro is the recommended one). */
export const RECOMMENDED_PLAN: PlanTier = 1;

export type PlaceCreateOption = {
  plan: PlanTier;
  place_cents: number;
  plan_cents: number;
  total_cents: number;
  currency: "usd";
  recommended: boolean;
  /** MESITA-6466, `premier_subscriptions` on: Pro and Max renew every year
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

/** The three products the add-a-place checkout sells, cheapest first. With
 *  `subscription` (MESITA-6466) Standard is the one picked first and Pro and
 *  Max say when and at what they renew. */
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

export const PLAN_STATUSES = ["none", "pending", "granted", "refund_pending", "refunded", "disputed"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const PLACE_CREATE_STATUSES = [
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

export const ROW_COLUMNS =
  "id, consumer_id, google_place_id, name, amount_cents, currency, livemode, status, checkout_session_id, payment_intent_id, stripe_charge_id, stripe_refund_id, expires_at, paid_at, claimed_at, create_attempts, refund_attempts, refund_reason, refunded_at, place_id, created_at, plan_tier, place_amount_cents, plan_amount_cents, plan_status, plan_grant_attempts, plan_granted_at, plan_refund_code, plan_refund_id, plan_refunded_at, partner_code, list_amount_cents, discount_cents, funnel_flow_id, plan_mode, stripe_subscription_id, anonymous";

/** One structured log line per event: `[place-create] <event> {json}`. */
export function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "warn" | "error" = "log"): void {
  console[level](`[place-create] ${event}`, JSON.stringify(fields));
}

// ── The store ────────────────────────────────────────────────────────────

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
   *  code, as the row now stands (commissionStep: record, transfer or void).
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

const TABLE = "place_creation_payments";

/** The add-funnel step a move to this status writes (MESITA-6390). */
export const FUNNEL_STEP_ON: Partial<Record<PlaceCreateStatus, AddStep>> = {
  paid: "add_paid",
  created: "place_added",
  expired: "add_abandoned",
};

export function supabasePlaceCreateDb(admin: SupabaseClient): PlaceCreateDb {
  const funnel = supabaseFunnel(admin);
  return {
    async get(id) {
      const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("id", id).maybeSingle();
      if (error) throw new Error(`place_create_read: ${error.message}`);
      return (data as PlaceCreateRow | null) ?? null;
    },
    async move(id, where, patch) {
      let q = admin
        .from(TABLE)
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", where.status);
      if (where.create_attempts !== undefined) q = q.eq("create_attempts", where.create_attempts);
      if (where.refund_attempts !== undefined) q = q.eq("refund_attempts", where.refund_attempts);
      if (where.checkout_session_id === null) q = q.is("checkout_session_id", null);
      if (where.claimed_before) q = q.lt("claimed_at", where.claimed_before);
      if (where.plan_status !== undefined) q = q.eq("plan_status", where.plan_status);
      if (where.plan_grant_attempts !== undefined) q = q.eq("plan_grant_attempts", where.plan_grant_attempts);
      const { data, error } = await q.select(ROW_COLUMNS);
      if (error) throw new Error(`place_create_move(${where.status}→${patch.status ?? where.status}): ${error.message}`);
      const moved = ((data ?? []) as PlaceCreateRow[])[0] ?? null;
      // MESITA-6390: a move that matched writes its funnel step, once per
      // flow (a replay writes nothing); never fails the move.
      const step = patch.status && patch.status !== where.status ? FUNNEL_STEP_ON[patch.status] : undefined;
      if (moved?.funnel_flow_id && moved.consumer_id && step) {
        await recordStep(funnel, {
          flowId: moved.funnel_flow_id,
          userId: moved.consumer_id,
          step,
          placeId: moved.place_id,
          door: await flowDoor(admin, moved.funnel_flow_id),
        });
      }
      return moved;
    },
    async due(status, livemode, limit, claimedBefore) {
      let q = admin.from(TABLE).select(ROW_COLUMNS).eq("status", status).eq("livemode", livemode);
      if (claimedBefore) q = q.lt("claimed_at", claimedBefore);
      const { data, error } = await q.order("created_at", { ascending: true }).limit(limit);
      if (error) throw new Error(`place_create_due(${status}): ${error.message}`);
      return (data ?? []) as PlaceCreateRow[];
    },
    async duePlans(livemode, limit) {
      const { data, error } = await admin
        .from(TABLE)
        .select(ROW_COLUMNS)
        .eq("livemode", livemode)
        .eq("status", "created")
        .in("plan_status", ["pending", "refund_pending"])
        .order("created_at", { ascending: true })
        .limit(limit);
      if (error) throw new Error(`place_create_due_plans: ${error.message}`);
      return (data ?? []) as PlaceCreateRow[];
    },
    async open(args) {
      const { data, error } = await admin.rpc("place_create_open", {
        p_consumer_id: args.consumerId,
        p_google_place_id: args.googlePlaceId,
        p_name: args.name,
        p_amount_cents: args.amountCents,
        p_livemode: args.livemode,
        p_max_open: MAX_OPEN_PER_GUEST,
        p_plan_tier: args.planTier,
        p_place_amount_cents: args.placeCents,
        p_plan_amount_cents: args.planCents,
        // Sent only with a code, so a start without one calls the function
        // exactly as before (MESITA-5752).
        ...(args.partnerCode
          ? { p_partner_code: args.partnerCode, p_list_amount_cents: args.listCents, p_discount_cents: args.discountCents ?? 0 }
          : {}),
        // MESITA-6466: sent only for a subscription, so the flag off calls it as before.
        ...(args.planMode === "subscription" ? { p_plan_mode: "subscription" } : {}),
        // MESITA-6630: sent only by the anonymous door; a signed start never marks a row.
        ...(args.anonymous ? { p_anonymous: true } : {}),
      });
      if (error) throw new Error(`place_create_open: ${error.message}`);
      const res = (data ?? {}) as { outcome?: string; row?: PlaceCreateRow };
      if ((res.outcome === "inserted" || res.outcome === "reused") && res.row) {
        return { outcome: res.outcome, row: res.row };
      }
      return { outcome: "too_many" };
    },
    async ipTake(ipKey, limit) {
      const { data, error } = await admin.rpc("place_create_ip_take", { p_ip: ipKey, p_limit: limit });
      if (error) throw new Error(`place_create_ip_take: ${error.message}`);
      return readOutcome(data).ok;
    },
    async hourStatuses(sinceIso, livemode) {
      const { data, error } = await admin
        .from(TABLE)
        .select("status")
        .eq("livemode", livemode)
        .gte("created_at", sinceIso)
        .limit(5000);
      if (error) throw new Error(`place_create_hour: ${error.message}`);
      return ((data ?? []) as Array<{ status: PlaceCreateStatus }>).map((r) => r.status);
    },
    async partnerCommission(stripe, row) {
      await commissionStep(admin, stripe, fromPlaceCreate(row));
    },
    async setFlow(id, flowId) {
      const { error } = await admin.from(TABLE).update({ funnel_flow_id: flowId }).eq("id", id).is("funnel_flow_id", null);
      if (error) throw new Error(`place_create_set_flow: ${error.message}`);
    },
  };
}

/** The row's partner commission step, when it carries a code (MESITA-5768).
 *  Never throws: the cron records or retries what fails here. */
async function stepCommission(db: PlaceCreateDb, stripe: StripeCall, row: PlaceCreateRow | null): Promise<void> {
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

export function supabasePlaceDeps(admin: SupabaseClient): PlaceDeps {
  return {
    async findPlace(googlePlaceId) {
      const found = await findPlaceByGooglePlaceId(admin, googlePlaceId);
      if (!found) return null;
      const { data: entity, error: entErr } = await admin
        .from("places")
        .select("creation_payment_id")
        .eq("id", found.id)
        .maybeSingle();
      if (entErr) throw new Error(`places lookup failed: ${entErr.message}`);
      const paid = (entity as { creation_payment_id?: string | null } | null)?.creation_payment_id ?? null;
      return { id: found.id, slug: found.slug, creation_payment_id: paid, state: found.state };
    },
    async createPlace(googlePlaceId, rowId) {
      // The verdict runs again here (F8): the create core applies Atlas's
      // category and Discovery's place rules. No review minimum (MESITA-6901).
      return await createMinimalPlace({
        admin,
        callerName: "place-create-payment",
        googlePlaceId,
        creationPaymentId: rowId,
      });
    },
    async placeSlug(placeId) {
      const { data, error } = await admin.from("places").select("slug").eq("id", placeId).maybeSingle();
      if (error) throw new Error(`places slug: ${error.message}`);
      return (data as { slug?: string } | null)?.slug ?? null;
    },
    async placeBuilding(placeId) {
      const { data, error } = await admin.from("places").select("status").eq("id", placeId).maybeSingle();
      if (error) throw new Error(`places status: ${error.message}`);
      return isPlaceBuilding((data as { status?: unknown } | null)?.status);
    },
    async addPlanDays(args) {
      const { data, error } = await admin.rpc("premier_add_days", {
        p_place_id: args.placeId,
        p_tier: args.tier,
        p_days: args.days,
        p_source: "purchase",
        p_by: args.by,
        p_request_id: args.requestId,
      });
      if (error) throw new Error(`premier_add_days: ${error.message}`);
      const res = (data ?? {}) as { result?: string; code?: string; replayed?: boolean };
      if (res.result === "ok") return { result: "ok", replayed: res.replayed === true };
      if (res.result === "refused") return { result: "refused", code: String(res.code ?? "refused") };
      throw new Error(`premier_add_days: unexpected answer ${JSON.stringify(data)}`);
    },
    async planDaysStand(placeId, requestId) {
      const { data, error } = await admin
        .from("place_manual_premier")
        .select("id")
        .eq("place_id", placeId)
        .eq("request_id", requestId)
        .limit(1);
      if (error) throw new Error(`place_manual_premier: ${error.message}`);
      return (data ?? []).length > 0;
    },
    syncSubscription(rowId, state) {
      return subscriptionEventStore(admin).sync(rowId, state);
    },
  };
}

// ── Checkout ─────────────────────────────────────────────────────────────

/** Where Stripe sends the guest back: `?place_create=<row>` (and `&cancel=1`). */
export function returnUrls(returnUrl: string, rowId: string): { success: string; cancel: string } {
  const sep = returnUrl.includes("?") ? "&" : "?";
  const success = `${returnUrl}${sep}place_create=${encodeURIComponent(rowId)}`;
  return { success, cancel: `${success}&cancel=1` };
}

/** Stripe's line, in the guest's words: "Create {name} on Mesita"
 *  (MESITA-6742, Pato: "word add was deprecated, now use Create"). */
export function checkoutLineName(name: string | null): string {
  const n = (name ?? "").trim();
  return (n ? `Create ${n} on Mesita` : "Create a place on Mesita").slice(0, 250);
}

/** The session's own expiry, fixed by the row so a retried create with the
 *  same idempotency key sends the same parameters. */
export function sessionExpiresSec(row: Pick<PlaceCreateRow, "created_at">): number {
  return Math.floor(Date.parse(row.created_at) / 1000) + CHECKOUT_TTL_SEC;
}

export const checkoutKey = (rowId: string) => `place-create-checkout-${rowId}`;
export const refundKey = (rowId: string) => `place-create-refund-${rowId}`;
/** MESITA-6577: the one-use coupon that takes a code's discount off a
 *  subscription add's first invoice. */
export const couponKey = (rowId: string) => `place-create-coupon-${rowId}`;
/** The plan's part only, after premier_add_days refused (MESITA-5712). */
export const planRefundKey = (rowId: string) => `place-create-plan-refund-${rowId}`;
/** premier_add_days's request id: the plan lands once per row. */
export const planRequestId = (rowId: string) => `place_create:${rowId}`;

/** Stripe's plan line: "Mesita Pro · Shows up higher · one year". */
export function checkoutPlanLineName(tier: 1 | 2): string {
  return `${refillLabel(tier)} · ${refillPerk(tier)} · one year`;
}

/** The line's picture on Stripe's page (Pato, 2026-11-29, MESITA-5203: "add
 *  a color or image or something"): Mesita's app icon, a PNG mesita.ai
 *  serves. Not the place's Google photo: Google wants its author shown next
 *  to it, and Stripe's line has no room for that. */
export const PLACE_CREATE_CHECKOUT_IMAGE = "https://mesita.ai/apple-icon";

export function placeCreateCheckoutParams(args: {
  /** The payer's Stripe Customer; null for an anonymous add (MESITA-6612):
   *  Checkout then names no customer. */
  customer: string | null;
  row: PlaceCreateRow;
  returnUrl: string;
  /** MESITA-6460: the stored Stripe Price of "Mesita Standard" (Admin ›
   *  Pricing's save made it). The place line charges that Price when the
   *  row's place part is its amount; a discounted or older part charges its
   *  own amount on the same Product. Absent: the line names itself (rows and
   *  tests from before the catalog). */
  standard?: CatalogPrice;
  /** MESITA-6466: a subscription row's yearly line (subscriptionLine: the
   *  stored yearly Pro or Max Price, or recurring price_data). Absent on a
   *  subscription row: recurring price_data at the row's plan amount. */
  planLine?: Record<string, unknown>;
  /** MESITA-6577: a subscription row with a partner code. `list` is the two
   *  parts at their list prices (they add up to the row's list_amount_cents)
   *  and `coupon` the duration-once coupon for the row's discount: the lines
   *  charge the list prices, the coupon takes the discount off the first
   *  invoice, and the yearly price renews in full. Required for such a row. */
  discount?: { list: { placeCents: number; planCents: number }; coupon: string };
}): Record<string, unknown> {
  const { row, standard } = args;
  const codedSubscription = isSubscriptionRow(row) && !!row.partner_code;
  if (codedSubscription) {
    const d = args.discount;
    if (!d || d.list.placeCents + d.list.planCents !== row.list_amount_cents) {
      throw new Error("place_create: a subscription with a code needs its list parts and coupon");
    }
  }
  const urls = returnUrls(args.returnUrl, row.id);
  const plan = row.plan_tier ?? 0;
  const metadata: Record<string, string> = {
    // The plan's shared keys (MESITA-6460): place_id is the row until the place exists.
    ...planCheckoutMetadata({ kind: "place_create", placeId: row.id, payerId: row.consumer_id ?? "", flowId: row.funnel_flow_id ?? null }),
    row_id: row.id,
    google_place_id: row.google_place_id,
  };
  // An anonymous row names no payer (MESITA-6612): Stripe metadata is strings,
  // so the keys are left out, never sent empty.
  if (row.consumer_id) metadata.consumer_id = row.consumer_id;
  else delete metadata.payer_id;
  const customer = args.customer ? { customer: args.customer } : {};
  // The code rides on the session so settle can match it (MESITA-5752).
  if (row.partner_code) metadata.partner_code = row.partner_code;
  // A subscription with a code charges its lines at list (MESITA-6577).
  const placeCents = codedSubscription ? args.discount!.list.placeCents : row.place_amount_cents ?? row.amount_cents;
  const planListCents = codedSubscription ? args.discount!.list.planCents : row.plan_amount_cents;
  const lineItems: Record<string, unknown>[] = [
    standard && standard.unitAmountCents === placeCents
      ? { quantity: 1, price: standard.priceId }
      : standard
      ? { quantity: 1, price_data: { currency: PLACE_CREATE_CURRENCY, unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY), product: standard.productId } }
      : {
        quantity: 1,
        price_data: {
          currency: PLACE_CREATE_CURRENCY,
          unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY),
          product_data: { name: checkoutLineName(row.name), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
        },
      },
  ];
  if (isSubscriptionRow(row) && (plan === 1 || plan === 2)) {
    // MESITA-6466: one Checkout in mode subscription, the one-time Standard
    // line beside the yearly plan line, both charged now (no trial_end).
    metadata.plan_tier = String(plan);
    metadata.plan_mode = "subscription";
    const subscriptionMeta: Record<string, string> = {
      // C5: the subscription names the payment row as its place until the
      // place exists; the plan's start points it at the place.
      ...planCheckoutMetadata({ kind: PREMIER_SUBSCRIPTION_KIND, placeId: row.id, payerId: row.consumer_id ?? "", flowId: row.funnel_flow_id ?? null }),
      tier: String(plan),
      place_create_row_id: row.id,
    };
    lineItems.push({
      quantity: 1,
      ...(args.planLine ?? {
        price_data: {
          currency: PLACE_CREATE_CURRENCY,
          unit_amount: toStripeAmount(planListCents, PLACE_CREATE_CURRENCY),
          recurring: { interval: "year", interval_count: 1 },
          product_data: { name: `${checkoutPlanLineName(plan)}, renews yearly` },
        },
      }),
    });
    return {
      mode: "subscription",
      payment_method_types: ["card"],
      ...customer,
      client_reference_id: row.id,
      success_url: urls.success,
      cancel_url: urls.cancel,
      expires_at: sessionExpiresSec(row),
      metadata,
      line_items: lineItems,
      // MESITA-6577: the code's discount, on the first invoice only.
      ...(codedSubscription ? { discounts: [{ coupon: args.discount!.coupon }] } : {}),
      subscription_data: {
        metadata: subscriptionMeta,
        description: `${refillLabel(plan)} · ${refillPerk(plan)} · ${(row.name ?? "").trim() || "a new place"}`.slice(0, 500),
      },
    };
  }
  if (plan > 0) {
    // One line per part, one payment (MESITA-5712).
    metadata.plan_tier = String(plan);
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: PLACE_CREATE_CURRENCY,
        unit_amount: toStripeAmount(row.plan_amount_cents, PLACE_CREATE_CURRENCY),
        product_data: { name: checkoutPlanLineName(plan as 1 | 2), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
      },
    });
  }
  return {
    mode: "payment",
    payment_method_types: ["card"],
    ...customer,
    client_reference_id: row.id,
    success_url: urls.success,
    cancel_url: urls.cancel,
    expires_at: sessionExpiresSec(row),
    metadata,
    line_items: lineItems,
    payment_intent_data: { metadata },
  };
}

export type SessionRead =
  | {
    kind: "paid";
    paymentIntent: string | null;
    charge: string | null;
    /** MESITA-6466: a subscription-mode session's subscription, and the invoice that paid it. */
    subscription?: string | null;
    invoice?: string | null;
  }
  /** Stripe still takes payment (`open`) or completed without payment (M1). */
  | { kind: "pending"; open: boolean; url: string | null }
  | { kind: "expired" }
  | { kind: "mismatch"; why: string; /** The session completed or paid: money may be involved, so the row stays open (M1). */ settled?: boolean };

/** What a session says about THIS row. Security: nothing is trusted unless
 *  the session is the row's own (id, metadata.row_id, guest) and charges the
 *  row's amount, currency and mode. Paid only on `payment_status = paid`. */
export function classifyPlaceCreateSession(session: Record<string, unknown>, row: PlaceCreateRow): SessionRead {
  const meta = (session.metadata ?? {}) as Record<string, string>;
  if (row.checkout_session_id && session.id !== row.checkout_session_id) return { kind: "mismatch", why: "session_id" };
  if (meta.row_id !== row.id) return { kind: "mismatch", why: "row_id" };
  // An anonymous row (MESITA-6612) matches only a session that names no guest.
  if ((meta.consumer_id ?? null) !== row.consumer_id) return { kind: "mismatch", why: "consumer" };
  // The total is the row's stored total, and the row's parts add up to it.
  if (session.amount_total !== toStripeAmount(row.amount_cents, row.currency)) return { kind: "mismatch", why: "amount" };
  if (row.place_amount_cents != null && row.place_amount_cents + (row.plan_amount_cents ?? 0) !== row.amount_cents) {
    return { kind: "mismatch", why: "parts" };
  }
  if ((meta.plan_tier ?? "0") !== String(row.plan_tier ?? 0)) return { kind: "mismatch", why: "plan" };
  // A discounted row: its total is the list less the discount, and the
  // session names the same code (MESITA-5752). A session for the list price
  // already failed the amount above.
  if (row.partner_code) {
    if (row.list_amount_cents == null || row.list_amount_cents - (row.discount_cents ?? 0) !== row.amount_cents) {
      return { kind: "mismatch", why: "discount" };
    }
  }
  if ((meta.partner_code ?? "") !== (row.partner_code ?? "")) return { kind: "mismatch", why: "partner_code" };
  if (String(session.currency ?? "").toLowerCase() !== row.currency) return { kind: "mismatch", why: "currency" };
  if (session.livemode !== row.livemode) return { kind: "mismatch", why: "livemode" };
  // MESITA-6466: a subscription row is paid only by a subscription session,
  // and a one-time row never by one (a session that names no mode is the
  // one-time kind, as every session before).
  const subscription = isSubscriptionRow(row);
  if ((session.mode === "subscription") !== subscription) return { kind: "mismatch", why: "mode" };
  if (subscription && session.payment_status === "paid") {
    const sub = idOfField(session.subscription);
    if (!sub) return { kind: "mismatch", why: "no_subscription" };
    return { kind: "paid", paymentIntent: null, charge: null, subscription: sub, invoice: idOfField(session.invoice) };
  }
  if (session.payment_status === "paid") {
    const pi = session.payment_intent;
    let paymentIntent: string | null = null;
    let charge: string | null = null;
    if (typeof pi === "string") paymentIntent = pi;
    else if (pi && typeof pi === "object") {
      const o = pi as { id?: unknown; latest_charge?: unknown };
      paymentIntent = typeof o.id === "string" ? o.id : null;
      const lc = o.latest_charge;
      charge = typeof lc === "string" ? lc : lc && typeof lc === "object" ? String((lc as { id?: unknown }).id ?? "") || null : null;
    }
    return { kind: "paid", paymentIntent, charge };
  }
  if (session.status === "expired") return { kind: "expired" };
  return {
    kind: "pending",
    open: session.status === "open",
    url: typeof session.url === "string" ? session.url : null,
  };
}

export async function readPlaceCreateSession(stripe: StripeCall, row: PlaceCreateRow): Promise<SessionRead> {
  const id = row.checkout_session_id;
  if (!id) return { kind: "mismatch", why: "no_session" };
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(id)}`, { expand: ["payment_intent"] });
  const read = classifyPlaceCreateSession(session, row);
  if (read.kind === "paid" && read.subscription && read.invoice) {
    // The first invoice's PaymentIntent, so a refund of the add can be made
    // (the session of a subscription names none).
    return { ...read, paymentIntent: await paymentIntentOfInvoice(stripe, read.invoice) };
  }
  if (read.kind !== "mismatch") return read;
  return { ...read, settled: session.status === "complete" || session.payment_status === "paid" };
}

/** MESITA-6630: was this row opened by the anonymous door? consumer_id null
 *  alone does not say so (a deleted guest's row is SET NULL too); the row's
 *  own `anonymous` mark does, set only by place_create_open p_anonymous. A row
 *  opened before the mark existed is unmarked: false. No Stripe read. */
export function openedAnonymously(row: Pick<PlaceCreateRow, "consumer_id" | "anonymous">): boolean {
  return row.anonymous === true && row.consumer_id === null;
}

/** The PaymentIntent that paid an invoice (invoice_payments on this API
 *  version; the invoice's own field before it), or null. */
export async function paymentIntentOfInvoice(stripe: StripeCall, invoiceId: string): Promise<string | null> {
  const list = await stripe("GET", "invoice_payments", { invoice: invoiceId, limit: 10 });
  for (const p of (list.data ?? []) as Record<string, unknown>[]) {
    const pi = idOfField(((p.payment ?? {}) as Record<string, unknown>).payment_intent);
    if (pi && (p.status === undefined || p.status === "paid")) return pi;
  }
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  return idOfField(invoice.payment_intent);
}

// ── Transitions (one conditional UPDATE each) ────────────────────────────

const nowIso = () => new Date().toISOString();

export function markPaid(
  db: PlaceCreateDb,
  row: PlaceCreateRow,
  paid: { paymentIntent: string | null; charge: string | null; subscription?: string | null },
) {
  return db.move(row.id, { status: "open" }, {
    status: "paid",
    payment_intent_id: paid.paymentIntent,
    stripe_charge_id: paid.charge,
    paid_at: nowIso(),
    ...(paid.subscription ? { stripe_subscription_id: paid.subscription } : {}),
  });
}

export function expireOpen(db: PlaceCreateDb, row: PlaceCreateRow) {
  return db.move(row.id, { status: "open" }, { status: "expired" });
}

/** paid → creating: the ONE create claim shared by the return EF and the cron. */
export function claimCreate(db: PlaceCreateDb, row: PlaceCreateRow) {
  return db.move(row.id, { status: "paid" }, { status: "creating", claimed_at: nowIso() });
}

/** A `creating` row whose runner died: re-claimed once per stale window, the
 *  dead run counted as an attempt (F9). */
export function reclaimStuck(db: PlaceCreateDb, row: PlaceCreateRow, nowMs: number) {
  return db.move(
    row.id,
    {
      status: "creating",
      create_attempts: row.create_attempts,
      claimed_before: new Date(nowMs - STUCK_CREATE_MS).toISOString(),
    },
    { claimed_at: new Date(nowMs).toISOString(), create_attempts: row.create_attempts + 1 },
  );
}

/** creating → created; a row with a plan starts owing it (plan_status pending). */
function finishCreated(db: PlaceCreateDb, row: PlaceCreateRow, placeId: string) {
  return db.move(row.id, { status: "creating" }, {
    status: "created",
    place_id: placeId,
    ...((row.plan_tier ?? 0) > 0 ? { plan_status: "pending" as const } : {}),
  });
}

function toRefundPending(
  db: PlaceCreateDb,
  row: PlaceCreateRow,
  reason: RefundReason,
  extra: Partial<PlaceCreateRow> = {},
) {
  return db.move(row.id, { status: "creating", create_attempts: row.create_attempts }, {
    status: "refund_pending",
    refund_reason: reason,
    ...extra,
  });
}

// ── Settling an open row against Stripe ──────────────────────────────────

/** Reads an open row's session and moves it: paid → paid, expired → expired,
 *  a session-less row past 10 min → expired. Answers the row after. */
export async function settleOpen(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  nowMs: number,
): Promise<PlaceCreateRow> {
  if (row.status !== "open") return row;
  if (!row.checkout_session_id) {
    if (nowMs - Date.parse(row.created_at) > SESSIONLESS_MS) {
      const moved = await expireOpen(db, row);
      if (moved) logEvent("expired", { row_id: row.id, why: "no_session" });
      return moved ?? (await db.get(row.id)) ?? row;
    }
    return row;
  }
  const read = await readPlaceCreateSession(stripe, row);
  if (read.kind === "mismatch") {
    logEvent("session_mismatch", { row_id: row.id, session_id: row.checkout_session_id, why: read.why }, "error");
    // A mismatched session that never completed cannot be paid once Stripe has
    // expired it: close the row after its expires_at plus a grace. A completed
    // or paid one keeps the row open for a person to look at (M1).
    const endsMs = row.expires_at ? Date.parse(row.expires_at) : NaN;
    if (!read.settled && Number.isFinite(endsMs) && nowMs > endsMs + MISMATCH_GRACE_MS) {
      const moved = await expireOpen(db, row);
      if (moved) logEvent("expired", { row_id: row.id, why: "session_mismatch" });
      return moved ?? (await db.get(row.id)) ?? row;
    }
    return row;
  }
  if (read.kind === "paid") {
    const moved = await markPaid(db, row, read);
    if (moved) logEvent("paid", { row_id: row.id, payment_intent: read.paymentIntent });
    await stepCommission(db, stripe, moved);
    return moved ?? (await db.get(row.id)) ?? row;
  }
  if (read.kind === "expired") {
    const moved = await expireOpen(db, row);
    if (moved) logEvent("expired", { row_id: row.id, why: "stripe_expired" });
    return moved ?? (await db.get(row.id)) ?? row;
  }
  // Pending: open, or complete-but-unpaid (stays open, never expired on time
  // alone, M1). Stripe expires an open session itself at expires_at.
  return row;
}

/** Checkout's cancel return: expire the session at Stripe and the row; if
 *  the session completed meanwhile, the row moves to paid instead (F12). */
export async function cancelOpen(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  nowMs: number,
): Promise<PlaceCreateRow> {
  if (row.status !== "open") return row;
  if (!row.checkout_session_id) {
    return (await expireOpen(db, row)) ?? (await db.get(row.id)) ?? row;
  }
  try {
    await stripe("POST", `checkout/sessions/${encodeURIComponent(row.checkout_session_id)}/expire`);
  } catch (err) {
    // Already complete or already expired: Stripe's own word decides.
    logEvent("cancel_expire_refused", { row_id: row.id, error: String(err) });
    return await settleOpen(db, stripe, row, nowMs);
  }
  const moved = await expireOpen(db, row);
  if (moved) logEvent("expired", { row_id: row.id, why: "cancel" });
  return moved ?? (await db.get(row.id)) ?? row;
}

// ── The create after payment ─────────────────────────────────────────────

/** A create outcome that may pass on a retry (Google 5xx/timeout, a DB
 *  hiccup, a slug race) vs a final one (the verdict, a dead listing). */
export function isTemporaryCreateFailure(outcome: CreatePlaceOutcome): boolean {
  if (outcome.ok) return false;
  const { status } = outcome;
  if (status >= 500 || status === 429 || status === 408) return true;
  return status === 409 && outcome.body.code === "slug_already_taken";
}

/** Runs the create for a row this runner holds in `creating`, and refunds
 *  when it cannot happen. Answers the row after. */
export async function runCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  if (row.status !== "creating") return row;
  const started = Date.now();

  // A place already there: ours (a retried create, F1) or someone else's.
  const already = async (found: FoundPlace | null): Promise<PlaceCreateRow | null> => {
    if (!found) return null;
    if (found.creation_payment_id === row.id) {
      const done = await finishCreated(db, row, found.id);
      if (done) logEvent("created", { row_id: row.id, place_id: found.id, via: "found_own" });
      return await createdThenCommission(db, stripe, places, done ?? (await db.get(row.id)) ?? row);
    }
    // A held place Mesita does not list (paused, archived) is not "already
    // there" for the payer: the refund says why (MESITA-6182).
    const reason: RefundReason = found.state === undefined || isPlaceOpenable(found.state) ? "already_exists" : "not_listed";
    const pending = await toRefundPending(db, row, reason, { place_id: found.id });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("refund_pending", { row_id: row.id, reason, place_id: found.id });
    return await refundRow(db, stripe, pending);
  };

  let outcome: CreatePlaceOutcome;
  try {
    const found = await already(await places.findPlace(row.google_place_id));
    if (found) return found;
    outcome = await places.createPlace(row.google_place_id, row.id);
  } catch (err) {
    outcome = { ok: false, status: 503, body: { ok: false, error: String(err) } };
  }

  if (outcome.ok) {
    const done = await finishCreated(db, row, outcome.place.id);
    logEvent("created", { row_id: row.id, place_id: outcome.place.id, ms: Date.now() - started });
    return await createdThenCommission(db, stripe, places, done ?? (await db.get(row.id)) ?? row);
  }

  // Lost the unique-index race (H3): whose place is it?
  if (existingFromDuplicate(outcome)) {
    try {
      const found = await already(await places.findPlace(row.google_place_id));
      if (found) return found;
    } catch (err) {
      outcome = { ok: false, status: 503, body: { ok: false, error: String(err) } };
    }
  }

  if (isTemporaryCreateFailure(outcome) || existingFromDuplicate(outcome)) {
    const attempts = row.create_attempts + 1;
    if (attempts < CREATE_ATTEMPTS_MAX) {
      const back = await db.move(row.id, { status: "creating", create_attempts: row.create_attempts }, {
        status: "paid",
        create_attempts: attempts,
      });
      logEvent("create_retry", { row_id: row.id, attempts, status: outcome.status, code: outcome.body.code ?? null });
      return back ?? (await db.get(row.id)) ?? row;
    }
    const pending = await toRefundPending(db, row, "create_failed", { create_attempts: attempts });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("refund_pending", { row_id: row.id, reason: "create_failed", attempts, status: outcome.status });
    return await refundRow(db, stripe, pending);
  }

  // Final: the verdict (422) or any other refusal refunds at once.
  const reason: RefundReason = outcome.status === 422 ? "verdict_failed" : "create_failed";
  const pending = await toRefundPending(db, row, reason);
  if (!pending) return (await db.get(row.id)) ?? row;
  logEvent("refund_pending", { row_id: row.id, reason, status: outcome.status, code: outcome.body.code ?? null });
  return await refundRow(db, stripe, pending);
}

/** paid → creating → the create. Null claim = someone else holds it. */
export async function claimAndCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  const claimed = await claimCreate(db, row);
  if (!claimed) return (await db.get(row.id)) ?? row;
  return await runCreate(db, stripe, places, claimed);
}

// ── The plan bought with the place (MESITA-5712) ─────────────────────────

/** A created row: its plan starts, then the partner's commission steps on
 *  the row as the plan left it. A plan still pending or refunding keeps the
 *  commission waiting (the cron transfers 50% of what was kept once the
 *  plan is final), so a plan refunded here is never commissioned. */
async function createdThenCommission(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  const after = await startPlanAfterCreate(db, stripe, places, row);
  await stepCommission(db, stripe, after);
  return after;
}

/** Right after the create: the plan starts now if the row owes one. Never
 *  throws: an error leaves the plan pending for the next runner. */
async function startPlanAfterCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || (row.plan_status !== "pending" && row.plan_status !== "refund_pending")) return row;
  try {
    return await advancePlan(db, stripe, places, row);
  } catch (err) {
    logEvent("plan_step_failed", { row_id: row.id, error: String(err) }, "error");
    return row;
  }
}

/** One step of a created row's plan: pending → the grant, refund_pending →
 *  the plan's refund. Any other row answers as it is. */
export function advancePlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  nowMs: number = Date.now(),
): Promise<PlaceCreateRow> {
  if (row.status !== "created") return Promise.resolve(row);
  if (row.plan_status === "pending") return grantPlan(db, stripe, places, row, nowMs);
  if (row.plan_status === "refund_pending") return refundPlan(db, stripe, row, places);
  return Promise.resolve(row);
}

/** Writes the plan's year through premier_add_days (request id
 *  `place_create:<row id>`, so a second runner's write is a replay), then
 *  pending → granted. An error keeps it pending with the count. `unlisted`
 *  (the place is paused, perhaps for a day) keeps it pending too, retried by
 *  every runner until PLAN_UNLISTED_WAIT_MS after the payment (MESITA-5893);
 *  any other refusal (archived, already a year queued), or `unlisted` past
 *  that wait, refunds the plan's part only. The place is never refunded
 *  here. */
export async function grantPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  nowMs: number = Date.now(),
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || row.plan_status !== "pending" || !row.place_id) return row;
  const tier = row.plan_tier;
  if (tier !== 1 && tier !== 2) return row;
  if (isSubscriptionRow(row)) return await startSubscriptionPlan(db, stripe, places, row, tier);
  const where: Where = { status: "created", plan_status: "pending" };
  let res: PlanGrantResult;
  try {
    res = await places.addPlanDays({
      placeId: row.place_id,
      tier,
      days: REFILL_PACK_DAYS,
      by: row.consumer_id ?? "",
      requestId: planRequestId(row.id),
    });
  } catch (err) {
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    const fields = { row_id: row.id, place_id: row.place_id, plan_grant_attempts: count, error: String(err) };
    if (count >= PLAN_GRANT_ALERT_AT) logEvent("plan_grant_failed", fields, "error");
    else logEvent("plan_grant_retry", fields);
    return moved ?? (await db.get(row.id)) ?? row;
  }
  if (res.result === "ok") {
    const done = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
    if (done) logEvent("plan_granted", { row_id: row.id, place_id: row.place_id, tier, replayed: res.replayed });
    const now = done ?? (await db.get(row.id)) ?? row;
    if (!done && now.plan_status !== "granted") {
      // Another runner was refused while this one wrote: the days stand.
      // refundPlan asks whether they do before it refunds, so a refund the
      // next pass would make becomes granted instead; one already made (or
      // disputed) is a guest holding both, and this alert is the line Pato
      // acts on.
      const alert = now.plan_status === "refunded" || now.plan_status === "disputed";
      logEvent(alert ? "plan_granted_after_refund_alert" : "plan_granted_after_refusal", {
        row_id: row.id,
        place_id: row.place_id,
        plan_status: now.plan_status,
        plan_amount_cents: row.plan_amount_cents,
      }, "error");
    }
    return now;
  }
  const paidMs = Date.parse(row.paid_at ?? row.created_at);
  if (res.code === "unlisted" && Number.isFinite(paidMs) && nowMs - paidMs < PLAN_UNLISTED_WAIT_MS) {
    // A paused place may be listed again: the plan waits, it is not refunded yet.
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    logEvent("plan_grant_waiting", { row_id: row.id, place_id: row.place_id, code: res.code, plan_grant_attempts: count },
      count === PLAN_GRANT_ALERT_AT ? "error" : "log");
    return moved ?? (await db.get(row.id)) ?? row;
  }
  const pending = await db.move(row.id, where, { plan_status: "refund_pending", plan_refund_code: res.code });
  if (!pending) return (await db.get(row.id)) ?? row;
  logEvent("plan_refund_pending", { row_id: row.id, place_id: row.place_id, tier, code: res.code }, "error");
  return await refundPlan(db, stripe, pending, places);
}

/** Stripe's idempotency keys of a subscription row's steps (MESITA-6466). */
export const subscriptionPlaceKey = (rowId: string) => `place-create-sub-place-${rowId}`;
export const subscriptionCancelKey = (rowId: string) => `place-create-sub-cancel-${rowId}`;

/** A subscription row's plan, once its place exists (MESITA-6466): the
 *  subscription's metadata.place_id moves from the payment row to the place
 *  (so the webhook's cross-check matches the premier_subscriptions row),
 *  then premier_subscription_sync adopts it under this row's id, from what
 *  Stripe says now; the place, payer and tier are this row's, never the
 *  metadata's. A second runner rewrites the same row (no second row). The
 *  place already holding live Premier (it cannot, for a place just made)
 *  cancels this subscription and refunds the plan's part. Anything else
 *  stays pending, counted, for the next runner. */
async function startSubscriptionPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  tier: 1 | 2,
): Promise<PlaceCreateRow> {
  const where: Where = { status: "created", plan_status: "pending" };
  const retry = async (why: string): Promise<PlaceCreateRow> => {
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    const fields = { row_id: row.id, place_id: row.place_id, subscription_id: row.stripe_subscription_id ?? null, plan_grant_attempts: count, error: why };
    logEvent(count >= PLAN_GRANT_ALERT_AT ? "subscription_start_failed" : "subscription_start_retry", fields, count >= PLAN_GRANT_ALERT_AT ? "error" : "log");
    return moved ?? (await db.get(row.id)) ?? row;
  };
  const subId = row.stripe_subscription_id;
  if (!subId || !row.place_id) return await retry("no_subscription");
  if (!places.syncSubscription) return await retry("no_writer");
  let res: SyncResult;
  try {
    const sub = await stripe(
      "POST",
      `subscriptions/${encodeURIComponent(subId)}`,
      { metadata: { place_id: row.place_id } },
      { idempotencyKey: subscriptionPlaceKey(row.id) },
    );
    const state = stateOf(sub, { sessionId: row.checkout_session_id, adopt: true, livemode: row.livemode });
    res = await places.syncSubscription(row.id, {
      ...state,
      subscription_id: state.subscription_id ?? subId,
      place_id: row.place_id,
      payer_id: row.consumer_id,
      tier: state.tier ?? tier,
    });
  } catch (err) {
    return await retry(String(err));
  }
  if (res.outcome === "synced" || res.outcome === "terminal") {
    // terminal: the row was written and has ended since (a refund, a
    // dispute); the plan did start.
    const done = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
    if (done) logEvent("subscription_started", { row_id: row.id, place_id: row.place_id, tier, subscription_id: subId, status: res.to ?? res.status ?? null });
    return done ?? (await db.get(row.id)) ?? row;
  }
  if (res.outcome === "duplicate") {
    const pending = await db.move(row.id, where, { plan_status: "refund_pending", plan_refund_code: "premier_already_active" });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("plan_refund_pending", { row_id: row.id, place_id: row.place_id, tier, code: "premier_already_active" }, "error");
    return await refundPlan(db, stripe, pending, places);
  }
  // unknown_row (Stripe's subscription is not live: incomplete, or ended
  // before the place was made) or a mismatch: a person looks at the alert.
  return await retry(`sync_${res.outcome}`);
}

/** Cancels a subscription row's subscription now, before any refund of it,
 *  so a refunded add never renews. A Stripe refusal (4xx other than 429:
 *  already cancelled, gone) counts as done and is logged; any other failure
 *  answers false and the refund waits for the next pass. A row with no
 *  subscription answers true. */
export async function cancelRowSubscription(stripe: StripeCall, row: PlaceCreateRow): Promise<boolean> {
  const subId = row.stripe_subscription_id;
  if (!subId) return true;
  try {
    const sub = await stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`, undefined, { idempotencyKey: subscriptionCancelKey(row.id) });
    logEvent("subscription_cancelled", { row_id: row.id, subscription_id: subId });
    // Stripe's cancel stops every invoice of the customer (MESITA-6495): the
    // same user's other Premier renewals get their collection back. The
    // cancel stands either way, so a failure here is logged only.
    try {
      await resumeOtherCollection(stripe, sub.customer, subId);
    } catch (err) {
      logEvent("collection_resume_failed", { row_id: row.id, subscription_id: subId, error: String(err) }, "error");
    }
    return true;
  } catch (err) {
    if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
      logEvent("subscription_cancel_refused", { row_id: row.id, subscription_id: subId, code: err.code ?? null }, "warn");
      return true;
    }
    logEvent("subscription_cancel_retry", { row_id: row.id, subscription_id: subId, error: String(err) }, "error");
    return false;
  }
}

/** Refunds plan_amount_cents of the row's payment, once (Stripe idempotency
 *  key per row), then refund_pending → refunded. `charge_already_refunded`
 *  (the whole charge went back by hand) → refunded; a disputed charge →
 *  disputed; any other failure stays refund_pending, retried every pass.
 *  First (MESITA-5893), with `places`: when the plan's days stand after all
 *  (a grant landed after the refusal), refund_pending → granted and nothing
 *  is refunded; a failed look refunds nothing this pass. */
export async function refundPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  places?: PlaceDeps,
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || row.plan_status !== "refund_pending") return row;
  const where: Where = { status: "created", plan_status: "refund_pending" };
  if (isSubscriptionRow(row)) {
    // MESITA-6466: the plan's part goes back only once the subscription is
    // cancelled, so it never renews.
    if (!(await cancelRowSubscription(stripe, row))) return row;
  } else if (places?.planDaysStand && row.place_id) {
    let stand: boolean;
    try {
      stand = await places.planDaysStand(row.place_id, planRequestId(row.id));
    } catch (err) {
      logEvent("plan_refund_retry", { row_id: row.id, step: "days_stand", error: String(err) }, "error");
      return row;
    }
    if (stand) {
      const kept = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
      if (kept) logEvent("plan_refund_cancelled", { row_id: row.id, place_id: row.place_id, why: "days_stand" }, "error");
      return kept ?? (await db.get(row.id)) ?? row;
    }
  }
  const finish = async (patch: Partial<PlaceCreateRow>, event: string, fields: Record<string, unknown> = {}) => {
    const done = await db.move(row.id, where, patch);
    if (done) {
      logEvent(event, { row_id: row.id, ...fields }, patch.plan_status === "disputed" ? "error" : "log");
      return done;
    }
    const now = (await db.get(row.id)) ?? row;
    // Another runner kept the plan while Stripe answered (MESITA-5893: it
    // found the days standing): the guest holds the days and this refund.
    if (now.plan_status === "granted") {
      logEvent("plan_refund_unrecorded_alert", { row_id: row.id, event, plan_amount_cents: row.plan_amount_cents, ...fields }, "error");
    }
    return now;
  };
  if (!row.payment_intent_id && !row.stripe_charge_id) {
    logEvent("plan_refund_failed", { row_id: row.id, error: "no_payment_intent" }, "error");
    return row;
  }
  try {
    const refund = await stripe(
      "POST",
      "refunds",
      {
        ...(row.payment_intent_id ? { payment_intent: row.payment_intent_id } : { charge: row.stripe_charge_id }),
        amount: toStripeAmount(row.plan_amount_cents, row.currency),
        metadata: { mesita_kind: "place_create", row_id: row.id, part: "plan", reason: row.plan_refund_code ?? "" },
      },
      { idempotencyKey: planRefundKey(row.id) },
    );
    const refundId = typeof refund.id === "string" ? refund.id : null;
    return await finish({ plan_status: "refunded", plan_refund_id: refundId, plan_refunded_at: nowIso() }, "plan_refunded", {
      refund_id: refundId,
      amount_cents: row.plan_amount_cents,
    });
  } catch (err) {
    if (err instanceof StripeError && err.code === "charge_already_refunded") {
      return await finish({ plan_status: "refunded", plan_refunded_at: nowIso() }, "plan_refunded", { via: "already_refunded" });
    }
    if (err instanceof StripeError && err.code === "charge_disputed") {
      return await finish({ plan_status: "disputed" }, "plan_disputed");
    }
    logEvent("plan_refund_retry", { row_id: row.id, temporary: isTemporaryStripeError(err), error: String(err) }, "error");
    return row;
  }
}

// ── Refunds ──────────────────────────────────────────────────────────────

/** A Stripe failure worth retrying: rate limits, 5xx, the network. */
export function isTemporaryStripeError(err: unknown): boolean {
  if (!(err instanceof StripeError)) return true;
  return err.httpStatus >= 500 || err.httpStatus === 429 || err.type === "api_error" ||
    err.code === "lock_timeout" || err.code === "rate_limit";
}

/** Refunds a refund_pending row in full, once (Stripe idempotency key per
 *  row). `charge_already_refunded` → refunded; a disputed charge → disputed;
 *  any other failure stays refund_pending with the count, retried every pass. */
export async function refundRow(db: PlaceCreateDb, stripe: StripeCall, row: PlaceCreateRow): Promise<PlaceCreateRow> {
  if (row.status !== "refund_pending") return row;
  // The payment goes back: its partner commission is void before any
  // transfer (MESITA-5768), or taken back in full if it was already
  // transferred (MESITA-5786: commissionStep's void stage reverses it, or
  // leaves it owed off the partner's next commissions).
  await stepCommission(db, stripe, row);
  const failed = async (error: string, temporary: boolean): Promise<PlaceCreateRow> => {
    const count = row.refund_attempts + 1;
    const moved = await db.move(row.id, { status: "refund_pending", refund_attempts: row.refund_attempts }, {
      refund_attempts: count,
    });
    if (count >= REFUND_ALERT_AT) {
      logEvent("refund_failed", { row_id: row.id, refund_attempts: count, temporary, error }, "error");
    } else {
      logEvent("refund_retry", { row_id: row.id, refund_attempts: count, temporary, error });
    }
    return moved ?? (await db.get(row.id)) ?? row;
  };
  if (!row.payment_intent_id && !row.stripe_charge_id) return await failed("no_payment_intent", false);
  // MESITA-6466: a subscription add refunded in full (the place was already
  // there, or could not be made) never renews: cancelled first.
  if (!(await cancelRowSubscription(stripe, row))) return await failed("subscription_cancel_failed", true);
  try {
    const refund = await stripe(
      "POST",
      "refunds",
      {
        ...(row.payment_intent_id ? { payment_intent: row.payment_intent_id } : { charge: row.stripe_charge_id }),
        metadata: { mesita_kind: "place_create", row_id: row.id, reason: row.refund_reason ?? "" },
      },
      { idempotencyKey: refundKey(row.id) },
    );
    const done = await db.move(row.id, { status: "refund_pending" }, {
      status: "refunded",
      stripe_refund_id: typeof refund.id === "string" ? refund.id : null,
      refunded_at: nowIso(),
    });
    if (done) logEvent("refunded", { row_id: row.id, refund_id: refund.id ?? null, reason: row.refund_reason });
    return done ?? (await db.get(row.id)) ?? row;
  } catch (err) {
    if (err instanceof StripeError && err.code === "charge_already_refunded") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "refunded", refunded_at: nowIso() });
      if (done) logEvent("refunded", { row_id: row.id, via: "already_refunded" });
      return done ?? (await db.get(row.id)) ?? row;
    }
    if (err instanceof StripeError && err.code === "charge_disputed") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "disputed" });
      if (done) logEvent("disputed", { row_id: row.id }, "error");
      return done ?? (await db.get(row.id)) ?? row;
    }
    return await failed(String(err), isTemporaryStripeError(err));
  }
}

// ── What Stripe says after the sale (MESITA-5672) ────────────────────────

/** The row a PaymentIntent paid. */
export async function placeCreateByPaymentIntent(admin: SupabaseClient, paymentIntent: string): Promise<PlaceCreateRow | null> {
  const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("payment_intent_id", paymentIntent).limit(1);
  if (error) throw new Error(`place_create_by_pi: ${error.message}`);
  return ((data ?? []) as PlaceCreateRow[])[0] ?? null;
}

/** The statuses a refund or a dispute made in Stripe may stamp over. open
 *  and creating are a runner's (the caller retries once it let go);
 *  refund_pending is refundRow's own refund on its way, though a dispute
 *  ends it; a dispute also lands on a refunded row. */
export const PLACE_CREATE_STAMP_FROM: Record<"refunded" | "disputed", readonly PlaceCreateStatus[]> = {
  refunded: ["paid", "created"],
  disputed: ["paid", "created", "refund_pending", "refunded"],
};

/** `row.status` → refunded | disputed, one conditional UPDATE; null when the
 *  row had moved. A paid row stamped here is never created; a created
 *  place stays. */
export function stampFromStripe(db: PlaceCreateDb, row: PlaceCreateRow, to: "refunded" | "disputed") {
  const patch: Partial<PlaceCreateRow> = to === "refunded"
    ? { status: "refunded", refund_reason: row.refund_reason ?? REFUNDED_IN_STRIPE, refunded_at: nowIso() }
    : { status: "disputed" };
  return db.move(row.id, { status: row.status }, patch);
}

// ── One step for a row (the return poll) ─────────────────────────────────

/** Advances a row as far as it goes without waiting on a create: open →
 *  paid (Stripe), paid → creating with the create handed to `background`
 *  (H2), refund_pending → one refund try, a created row's owed plan → one
 *  grant or plan refund try. Rows of the other Stripe mode are never
 *  touched (C2). */
export async function advanceForPoll(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  opts: { livemode: boolean; nowMs: number; cancel?: boolean; background: (p: Promise<unknown>) => void },
): Promise<PlaceCreateRow> {
  if (row.livemode !== opts.livemode) return row;
  let cur = row;
  if (cur.status === "open") {
    cur = opts.cancel ? await cancelOpen(db, stripe, cur, opts.nowMs) : await settleOpen(db, stripe, cur, opts.nowMs);
  }
  if (cur.status === "paid") {
    const claimed = await claimCreate(db, cur);
    if (claimed) {
      opts.background(runCreate(db, stripe, places, claimed));
      return claimed;
    }
    return (await db.get(cur.id)) ?? cur;
  }
  if (cur.status === "refund_pending") opts.background(refundRow(db, stripe, cur));
  if (cur.status === "created" && (cur.plan_status === "pending" || cur.plan_status === "refund_pending")) {
    opts.background(startPlanAfterCreate(db, stripe, places, cur));
  }
  return cur;
}

// ── The sweep (cron) ─────────────────────────────────────────────────────

export type SweepCounts = {
  open: number;
  paid: number;
  created: number;
  reclaimed: number;
  refunded: number;
  /** Plans that moved on this pass: granted, refunded or disputed (MESITA-5712). */
  plans: number;
  failed: number;
};

export async function sweepPlaceCreates(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  opts: { livemode: boolean; nowMs: number; limit: number; createLimit: number },
): Promise<SweepCounts> {
  const counts: SweepCounts = { open: 0, paid: 0, created: 0, reclaimed: 0, refunded: 0, plans: 0, failed: 0 };
  const { livemode, nowMs, limit } = opts;
  let creates = 0;
  // One create is one run; a row past the budget is not run, not counted and
  // (for a stuck row) not reclaimed (MESITA-6184). `paid` counts the paid rows
  // that actually ran.
  const budgetSpent = () => creates >= opts.createLimit;
  const create = async (run: () => Promise<PlaceCreateRow>, paid = false) => {
    if (budgetSpent()) return;
    creates++;
    if (paid) counts.paid++;
    const after = await run();
    if (after.status === "created") counts.created++;
    if (after.status === "refunded") counts.refunded++;
  };

  // 1. Open rows: ask Stripe.
  for (const row of await db.due("open", livemode, limit)) {
    try {
      const after = await settleOpen(db, stripe, row, nowMs);
      if (after.status !== "open") counts.open++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "open", error: String(err) }, "error");
    }
  }
  // 2. Paid rows: claim and create.
  for (const row of await db.due("paid", livemode, limit)) {
    try {
      await create(() => claimAndCreate(db, stripe, places, row), true);
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "paid", error: String(err) }, "error");
    }
  }
  // 3. Creating rows whose runner died.
  const stale = new Date(nowMs - STUCK_CREATE_MS).toISOString();
  for (const row of await db.due("creating", livemode, limit, stale)) {
    // The create budget is spent: leave the row unclaimed, so its attempts are
    // not used up by a create this pass will not run.
    if (budgetSpent()) break;
    try {
      const claimed = await reclaimStuck(db, row, nowMs);
      if (!claimed) continue;
      counts.reclaimed++;
      logEvent("reclaimed", { row_id: row.id, create_attempts: claimed.create_attempts });
      await create(() => runCreate(db, stripe, places, claimed));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "creating", error: String(err) }, "error");
    }
  }
  // 4. Refunds owed.
  for (const row of await db.due("refund_pending", livemode, limit)) {
    try {
      if ((await refundRow(db, stripe, row)).status === "refunded") counts.refunded++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "refund", error: String(err) }, "error");
    }
  }
  // 5. Plans owed on created rows: the grant again (an error never refunds
  // the place), or the plan's refund again.
  for (const row of await db.duePlans(livemode, limit)) {
    try {
      const after = await advancePlan(db, stripe, places, row, nowMs);
      if (after.plan_status !== row.plan_status) counts.plans++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "plan", error: String(err) }, "error");
    }
  }
  // 6. The hour's line: how many Checkouts started, paid and ran out.
  try {
    const statuses = await db.hourStatuses(new Date(nowMs - 3_600_000).toISOString(), livemode);
    const started = statuses.length;
    const expired = statuses.filter((s) => s === "expired").length;
    const paid = statuses.filter((s) => s !== "open" && s !== "expired").length;
    logEvent("hour", {
      livemode,
      started,
      paid,
      expired,
      unpaid_rate: started > 0 ? Math.round((expired / started) * 1000) / 1000 : 0,
    });
  } catch (err) {
    logEvent("hour_failed", { error: String(err) }, "error");
  }
  return counts;
}

// ── What the guest reads ─────────────────────────────────────────────────

export type PlaceCreateView = {
  ok: true;
  status: PlaceCreateStatus;
  amount_cents: number;
  currency: "usd";
  name: string | null;
  /** `building` while its first build runs (MESITA-6926): the add screen waits. */
  place: { id: string; slug: string; building?: true } | null;
  /** Only on a row that bought a plan (MESITA-5712). */
  plan?: { tier: 1 | 2; status: PlanStatus; place_cents: number; plan_cents: number; renews?: true };
  /** Only on a row paid with a partner code (MESITA-5752). */
  partner_code?: string;
  list_cents?: number;
  discount_cents?: number;
};

export async function viewOf(places: PlaceDeps, row: PlaceCreateRow): Promise<PlaceCreateView> {
  let place: { id: string; slug: string; building?: true } | null = null;
  if (row.place_id) {
    const slug = await places.placeSlug(row.place_id);
    if (slug) {
      const building = places.placeBuilding ? await places.placeBuilding(row.place_id) : false;
      place = building ? { id: row.place_id, slug, building: true } : { id: row.place_id, slug };
    }
  }
  const view: PlaceCreateView = {
    ok: true,
    status: row.status,
    amount_cents: row.amount_cents,
    currency: "usd",
    name: row.name,
    place,
  };
  if (row.plan_tier === 1 || row.plan_tier === 2) {
    view.plan = {
      tier: row.plan_tier,
      status: row.plan_status,
      place_cents: row.place_amount_cents ?? row.amount_cents - row.plan_amount_cents,
      plan_cents: row.plan_amount_cents,
      ...(isSubscriptionRow(row) ? { renews: true as const } : {}),
    };
  }
  if (row.partner_code && row.list_amount_cents != null) {
    view.partner_code = row.partner_code;
    view.list_cents = row.list_amount_cents;
    view.discount_cents = row.discount_cents ?? 0;
  }
  return view;
}

// ── Starting a paid add ──────────────────────────────────────────────────

export type StartAnswer =
  | { status: number; body: Record<string, unknown> };

export type StartDeps = {
  db: PlaceCreateDb;
  places: Pick<PlaceDeps, "findPlace">;
  /** null when Stripe has no key for this mode. */
  stripe: StripeCall | null;
  livemode: boolean;
  /** The payer's Stripe Customer; an anonymous start answers null (MESITA-6612). */
  ensureCustomer: () => Promise<string | null>;
  /** The start's own check of a sent partner code (code.ts
   *  partnerCodeForStart); absent, a sent code is not available. */
  checkPartnerCode?: (raw: unknown) => Promise<StartPartnerCode>;
  config: {
    createOnOpen: boolean;
    paid: boolean;
    /** The seed's price to add a place, when `prices` is absent. */
    priceCents: number;
    startsPerIpHour: number;
    /** The `genesis_premier_plans` flag. Since MESITA-6697 the add sells the
     *  place with or without Premier whatever it says. */
    plansOn: boolean;
    /** MESITA-6466, the `premier_subscriptions` flag: on, Pro and Max are a
     *  yearly subscription (one Checkout in mode subscription), the tiers are
     *  on sale whatever `plansOn` says; a partner code takes its 20% off the
     *  first invoice (MESITA-6577). Absent or off: exactly as before. */
    subscriptionsOn?: boolean;
  };
  /** The keyed hash of the caller's address (the door refuses a call with none). */
  ipKey: string;
  /** May this guest add this place? The consumer-create verdict the preview
   *  uses (MESITA-6184), read before any row or Checkout: a refusal answer to
   *  send back, or null when the add may go on. Absent: not asked. */
  checkAddable?: (googlePlaceId: string) => Promise<StartAnswer | { country: string | null } | null>;
  /** MESITA-6612: the anonymous door takes the address's start slot
   *  (startsPerIpHour) before `checkAddable`'s paid Google read, whatever the
   *  verdict, so a refused start still spends one and an address over the
   *  limit makes no Google call; `openAndCheckout` then takes none. Absent
   *  (the signed doors): the slot is taken once per fresh row, as before. */
  addressSlotFirst?: boolean;
  /** MESITA-6354: Admin › Pricing's prices, one per product in every
   *  country (MESITA-6388); absent, the seed. */
  prices?: PlatformPrices;
  /** MESITA-6460: the stored Stripe Price of "Mesita Standard" for the
   *  saved price, read after the key check. A missing or stale one (or a
   *  failed read) still opens the Checkout at the saved amount: price_data on
   *  the stale row's Product, or an inline product_data line, with a
   *  `catalog_price_missing` warning naming the price_key. Absent: the line
   *  names itself. */
  catalog?: (placeCents: number) => Promise<CatalogRead>;
  /** MESITA-6460: the env var that fixes a missing Stripe key (named in the
   *  503 not_configured). Absent: 503 stripe_unavailable. */
  stripeKeyVar?: string;
  /** MESITA-6466: the stored yearly Pro or Max Price for the saved amount
   *  (subscription starts only). A miss or a failed read still opens the
   *  Checkout: recurring price_data, with a `catalog_price_missing` line. */
  planCatalog?: (tier: 1 | 2, cents: number) => Promise<CatalogRead>;
  nowMs: number;
};

export type StartInput = {
  /** null: the guest web's anonymous add (MESITA-6612). */
  consumerId: string | null;
  googlePlaceId: string;
  name: string | null;
  returnUrl: string;
  /** The plan bought with the place; missing is 0, the place only. */
  plan?: PlanTier;
  /** MESITA-5752: the `partner_code` the body sent, unchecked. */
  partnerCode?: unknown;
  /** MESITA-6630: set only by startAnonymousPlaceCreateCheckout; with
   *  consumerId null it marks the row anonymous. */
  anonymous?: true;
};

/** The start once its code was checked: the stored code, or null; and the
 *  stored "Mesita Standard" Price the place line charges (MESITA-6460). */
type CheckedInput = StartInput & {
  code: string | null;
  standard?: CatalogPrice;
  planLine?: Record<string, unknown>;
  /** MESITA-6577: a subscription start with a code: the parts at list. */
  listParts?: { placeCents: number; planCents: number };
};

/** The start's success answer for a row: its total, and its plan when it has one. */
function startBody(row: PlaceCreateRow, url: string): Record<string, unknown> {
  const body: Record<string, unknown> = { ok: true, url, row_id: row.id, amount_cents: row.amount_cents, currency: "usd" };
  if ((row.plan_tier ?? 0) > 0) {
    body.plan = row.plan_tier;
    body.place_cents = row.place_amount_cents;
    body.plan_cents = row.plan_amount_cents;
    // MESITA-6466: the plan renews yearly at its own price.
    if (isSubscriptionRow(row)) {
      body.mode = "subscription";
      body.renews_on = renewsOn(Date.parse(row.created_at));
    }
  }
  if (row.partner_code && row.list_amount_cents != null) {
    Object.assign(body, partnerAnswerFields({ status: "ok", code: row.partner_code }, {
      list_cents: row.list_amount_cents,
      discount_cents: row.discount_cents ?? 0,
    }));
  }
  return body;
}

const refuse = (code: string, error: string, status = 200): StartAnswer => ({ status, body: { ok: false, code, error } });
const STRIPE_DOWN = "Payments are not available right now.";

/** consumer-place-create-start, past auth and parsing. */
export async function startPlaceCreate(deps: StartDeps, raw: StartInput): Promise<StartAnswer> {
  const { config } = deps;
  const input: CheckedInput = { ...raw, code: null };
  if (!config.createOnOpen) return refuse("create_off", "Adding places to Mesita is off right now.");

  // F4: a place Mesita holds opens, no Checkout and no row.
  const found = await deps.places.findPlace(input.googlePlaceId);
  // A held place Mesita does not list (paused, archived) is not opened
  // (MESITA-6182): no Checkout, and the guest is told why.
  if (found && found.state !== undefined && !isPlaceOpenable(found.state)) {
    return refuse("place_not_listed", "This place isn't available on Mesita right now.");
  }
  if (found) {
    const place = isPlaceBuilding(found.state)
      ? { id: found.id, slug: found.slug, building: true }
      : { id: found.id, slug: found.slug };
    return { status: 200, body: { ok: true, exists: true, place } };
  }
  if (!config.paid) return refuse("free_mode", "Adding this place is free right now.");
  const plan = input.plan ?? 0;
  // MESITA-6612: an anonymous add (the guest web, no sign-in) names no payer.
  // MESITA-6756 (Pato: "you can add premier without [signing in], it's
  // okey"): it may buy Premier with the place; the plan is granted with no
  // payer (premier_add_days by "", payer_id null). Since MESITA-6759 a
  // referral code works there too.
  const subscriptionsOn = config.subscriptionsOn === true;
  // MESITA-6697 (Pato, 2026-12-11): the add always offers "Add place" and
  // "Add place with Premier", whatever `genesis_premier_plans` says. A code
  // works on both and takes 20% off the whole payment (MESITA-6759, Pato:
  // "the referral code works for create too").
  const planMode: PlanMode = subscriptionsOn && plan > 0 ? "subscription" : "pack";

  const stripe = deps.stripe;
  if (!stripe) {
    if (deps.stripeKeyVar) {
      logEvent("not_configured", { env_var: deps.stripeKeyVar }, "error");
      return { status: 503, body: keyNotConfigured(deps.stripeKeyVar) };
    }
    return refuse("stripe_unavailable", STRIPE_DOWN, 503);
  }

  // The anonymous door spends its address slot first, before the code is
  // looked up (so codes cannot be tried without end) and before Google.
  if (deps.addressSlotFirst && !(await deps.db.ipTake(deps.ipKey, config.startsPerIpHour))) {
    logEvent("slow_down", { consumer_id: input.consumerId, before: "google_read" });
    return refuse("slow_down", "Too many tries. Try again in an hour.");
  }
  // The partner code (MESITA-5752), checked here again: a refused one stops
  // the start, never a silent full price.
  let code: StartPartnerCode = { status: "none" };
  if (partnerCodeSent(raw.partnerCode)) {
    try {
      code = deps.checkPartnerCode ? await deps.checkPartnerCode(raw.partnerCode) : { status: "not_available" };
    } catch (err) {
      logEvent("partner_code_failed", { consumer_id: input.consumerId, error: String(err) }, "error");
      return refuse("partner_code_unavailable", "The code could not be checked. Try again.", 503);
    }
  }
  // A refused code, or one sent while partner codes are off
  // (partner_codes_off, MESITA-5894): nothing opens, never the list price
  // behind the discounted button.
  const codeRefused = startCodeRefusal(code);
  if (codeRefused) {
    logEvent("partner_code_refused", { consumer_id: input.consumerId, code: String(codeRefused.code) });
    return { status: 200, body: codeRefused };
  }
  if (code.status === "ok") input.code = code.code;

  // The place must be addable before any row opens or Stripe is asked: the
  // same verdict the preview shows (MESITA-6184). Its read names the place's
  // country, logged with the charge; the price is the same in every country
  // (MESITA-6388).
  let country: string | null = null;
  if (deps.checkAddable) {
    const addable = await deps.checkAddable(input.googlePlaceId);
    if (addable && "status" in addable) return addable;
    country = addable?.country ?? null;
  }
  // The server prices both parts; the client only names the plan. A code
  // takes its share off the whole payment, spread over its lines
  // (MESITA-6759); on a subscription add, off the first invoice by a coupon
  // (MESITA-6577).
  const prices = deps.prices ?? platformPricesFrom({ place_create_cents: { default: config.priceCents } });
  const parts = placeCreateParts(prices.place_create_cents.default, plan, premierPackCentsFor(prices), planMode === "subscription");
  // MESITA-6460: the place line charges the Stripe Price Admin › Pricing's
  // save stored for this price. None yet, or one for another amount, must not
  // stop a paid add that worked before the catalog: the line charges the
  // saved amount as price_data (on the stale row's Product, else an inline
  // one) and one warning names the price_key until Admin › Pricing saves it.
  if (deps.catalog) {
    let read: CatalogRead | null = null;
    try {
      read = await deps.catalog(prices.place_create_cents.default);
    } catch (err) {
      logEvent("catalog_price_missing", { price_key: "place_create_cents", why: "read_failed", error: String(err) }, "warn");
    }
    if (read && !read.ok) {
      logEvent("catalog_price_missing", { price_key: read.body.price_key, why: read.stale ? "stale" : "none" }, "warn");
    }
    input.standard = read ? (read.ok ? read.price : read.stale) : undefined;
  }
  // MESITA-6466: the yearly line charges the stored Pro or Max Price, as the
  // Premier door does; a miss falls back to recurring price_data.
  if (planMode === "subscription" && (plan === 1 || plan === 2)) {
    const planCents = premierPackCentsFor(prices)[plan];
    let read: CatalogRead | null = null;
    if (deps.planCatalog) {
      try {
        read = await deps.planCatalog(plan, planCents);
      } catch (err) {
        logEvent("catalog_price_missing", { price_key: plan === 1 ? "premier_pro_cents" : "premier_max_cents", why: "read_failed", error: String(err) }, "warn");
      }
      if (read && !read.ok) logEvent("catalog_price_missing", { price_key: read.body.price_key, why: read.stale ? "stale" : "none" }, "warn");
    }
    input.planLine = subscriptionLine(read, plan, planCents);
  }
  const price = partnerPrice(parts.totalCents, input.code);
  // MESITA-6375: the place's country, and what the add charges.
  logEvent("place_create_priced", {
    consumer_id: input.consumerId,
    google_place_id: input.googlePlaceId,
    country,
    plan,
    place_cents: parts.placeCents,
    plan_cents: parts.planCents,
    charge_cents: price.charge_cents,
  });
  const [placeCharge, planCharge] = plan === 0
    ? [price.charge_cents, 0]
    : discountedLines([parts.placeCents, parts.planCents], price.discount_cents);
  if (input.code && planMode === "subscription") input.listParts = { placeCents: parts.placeCents, planCents: parts.planCents };
  if (input.code && price.charge_cents < MIN_CHARGE_CENTS[PLACE_CREATE_CURRENCY]) {
    return refuse("below_minimum", "This amount is below Stripe's minimum charge.");
  }
  const openArgs: OpenArgs = {
    consumerId: input.consumerId,
    googlePlaceId: input.googlePlaceId,
    name: input.name,
    amountCents: price.charge_cents,
    livemode: deps.livemode,
    planTier: plan,
    placeCents: placeCharge,
    planCents: planCharge,
    ...(input.code ? { partnerCode: input.code, listCents: price.list_cents, discountCents: price.discount_cents } : {}),
    ...(planMode === "subscription" ? { planMode } : {}),
    // MESITA-6630: only the anonymous door, and only with no payer, marks the row.
    ...(input.anonymous && input.consumerId === null ? { anonymous: true as const } : {}),
  };
  return await openAndCheckout(deps, stripe, openArgs, input);
}

async function openAndCheckout(deps: StartDeps, stripe: StripeCall, openArgs: OpenArgs, input: CheckedInput): Promise<StartAnswer> {
  const { db } = deps;
  let opened = await db.open(openArgs);
  // A reused row is kept only while its own Checkout still takes payment.
  for (let pass = 0; pass < 2 && opened.outcome === "reused"; pass++) {
    const row = opened.row;
    const reuse = await reuseOpen(deps, stripe, row, input);
    if (reuse) return reuse;
    opened = await db.open(openArgs);
  }
  if (opened.outcome === "too_many") {
    return refuse("too_many_open", "You have 3 adds waiting for payment. Finish or cancel one first.");
  }
  if (opened.outcome === "reused") return refuse("stripe_unavailable", STRIPE_DOWN, 503);

  // A fresh row that cannot go on closes: no row stays open, no Checkout exists.
  const closeFresh = async () => {
    try {
      await db.move(opened.row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
    } catch (err) {
      logEvent("expire_row_failed", { row_id: opened.row.id, error: String(err) }, "error");
    }
  };

  // Ten starts per hour per address, across accounts (CEO voice fix). Spent
  // here, once per fresh row, just before a Checkout session is created: a
  // reused row or a refused start takes none (MESITA-6184).
  // The anonymous door (addressSlotFirst) took its slot before the Google read.
  if (!deps.addressSlotFirst && !(await db.ipTake(deps.ipKey, deps.config.startsPerIpHour))) {
    await closeFresh();
    logEvent("slow_down", { consumer_id: input.consumerId });
    return refuse("slow_down", "Too many tries. Try again in an hour.");
  }

  return await openCheckout(deps, stripe, opened.row, input);
}

/** A second start for a place with an open row: its own session if Stripe
 *  still takes it, the return screen if it was paid meanwhile, or null after
 *  expiring it (the caller opens a fresh row). M4: the row's own amount. A
 *  row opened for another plan is closed first (MESITA-5712). */
async function reuseOpen(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: CheckedInput,
): Promise<StartAnswer | null> {
  const back = returnUrls(input.returnUrl, row.id).success;
  const ok = (url: string): StartAnswer => ({ status: 200, body: startBody(row, url) });
  // Another plan, or another code (or a code now and none then): the open
  // row's price is not this start's, so it closes first.
  if (
    (row.plan_tier ?? 0) !== (input.plan ?? 0) || (row.partner_code ?? null) !== input.code ||
    // MESITA-6466: the flag turned while a Checkout was open: another sale.
    isSubscriptionRow(row) !== (input.planLine !== undefined)
  ) {
    return await closeForPlanChange(deps, stripe, row, back);
  }
  if (!row.checkout_session_id) {
    // Another start is opening this row's Checkout right now: the same
    // idempotency key and parameters give back the same session.
    if (deps.nowMs - Date.parse(row.created_at) < 60_000) return await openCheckout(deps, stripe, row, input);
    await expireOpen(deps.db, row);
    return null;
  }
  const read = await readPlaceCreateSession(stripe, row);
  if (read.kind === "pending" && read.open && read.url) return ok(read.url);
  if (read.kind === "paid") {
    // MESITA-5935: the commission is recorded here too, as settleOpen does,
    // so the cron is not its only path.
    const moved = await markPaid(deps.db, row, read);
    await stepCommission(deps.db, stripe, moved);
    return ok(back);
  }
  if (read.kind === "pending") return ok(back); // complete, payment settling (M1)
  if (read.kind === "mismatch") {
    logEvent("session_mismatch", { row_id: row.id, why: read.why }, "error");
    return ok(back);
  }
  await expireOpen(deps.db, row);
  return null;
}

/** The guest picked another plan than the open row's: its Checkout and the
 *  row expire, and the caller opens a fresh row at the new plan's price. A
 *  session paid meanwhile moves the row to paid and answers its return
 *  screen; the old plan is what was paid for. A row with no session yet is
 *  expired only while it still names none, so no live Checkout is ever left
 *  on an expired row. When Stripe would not close a session that is still
 *  open and unpaid (a transient failure), the answer is 503
 *  stripe_unavailable: the guest tries again, never lands on the old row's
 *  waiting screen (MESITA-5893). */
async function closeForPlanChange(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  back: string,
): Promise<StartAnswer | null> {
  let cur = row;
  if (!cur.checkout_session_id) {
    const moved = await deps.db.move(cur.id, { status: "open", checkout_session_id: null }, { status: "expired" });
    if (moved) {
      logEvent("expired", { row_id: cur.id, why: "plan_changed" });
      return null;
    }
    const now = await deps.db.get(cur.id);
    if (!now || now.status === "expired") return null;
    if (now.status !== "open" || !now.checkout_session_id) return { status: 200, body: startBody(now, back) };
    cur = now;
  }
  const after = await cancelOpen(deps.db, stripe, cur, deps.nowMs);
  if (after.status === "expired") {
    logEvent("expired", { row_id: cur.id, why: "plan_changed" });
    return null;
  }
  // Still open and unpaid: Stripe would not close it this time.
  if (after.status === "open") {
    logEvent("plan_change_blocked", { row_id: cur.id, why: "expire_failed" }, "error");
    return refuse("stripe_unavailable", STRIPE_DOWN, 503);
  }
  // Paid meanwhile: the guest sees that row.
  return { status: 200, body: startBody(after, back) };
}

async function openCheckout(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: CheckedInput,
): Promise<StartAnswer> {
  let sessionId = "";
  try {
    const customer = await deps.ensureCustomer();
    const discount = isSubscriptionRow(row) && row.partner_code ? await firstInvoiceCoupon(stripe, row, input) : undefined;
    const session = await stripe(
      "POST",
      "checkout/sessions",
      placeCreateCheckoutParams({ customer, row, returnUrl: input.returnUrl, standard: input.standard, planLine: input.planLine, discount }),
      { idempotencyKey: checkoutKey(row.id) },
    );
    sessionId = String(session.id ?? "");
    const url = typeof session.url === "string" ? session.url : "";
    if (!sessionId || !url) throw new Error("checkout: no id or url");
    if (row.checkout_session_id === sessionId) return { status: 200, body: startBody(row, url) };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const set = await deps.db.move(row.id, { status: "open", checkout_session_id: null }, {
          checkout_session_id: sessionId,
          expires_at: new Date(sessionExpiresSec(row) * 1000).toISOString(),
        });
        const now = set ?? (await deps.db.get(row.id));
        if (now && now.status === "open" && now.checkout_session_id === sessionId) {
          if (set) {
            logEvent("started", { row_id: row.id, amount_cents: row.amount_cents, plan_tier: row.plan_tier ?? 0, livemode: row.livemode });
          }
          return { status: 200, body: startBody(row, url) };
        }
        if (now && now.status === "open" && now.checkout_session_id) {
          // A concurrent start stored its own session first: that one is the
          // row's; ours is closed below and the guest gets the row's.
          const theirs = await readPlaceCreateSession(stripe, now);
          try {
            await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
          } catch (err) {
            logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
          }
          const theirUrl = theirs.kind === "pending" && theirs.open && theirs.url
            ? theirs.url
            : returnUrls(input.returnUrl, row.id).success;
          return { status: 200, body: startBody(now, theirUrl) };
        }
        break;
      } catch (err) {
        logEvent("session_write_failed", { row_id: row.id, attempt: attempt + 1, error: String(err) }, "error");
      }
    }
    // Nobody can settle a session the row doesn't name: close it.
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
    }
  } catch (err) {
    logEvent("checkout_failed", { row_id: row.id, error: String(err) }, "error");
  }
  try {
    // Only a row no session was stored on: a concurrent start's live
    // Checkout on the same row is left alone.
    await deps.db.move(row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
  } catch (err) {
    logEvent("expire_row_failed", { row_id: row.id, error: String(err) }, "error");
  }
  return refuse("stripe_unavailable", "Couldn't open checkout. Try again.", 503);
}

/** MESITA-6577: the coupon that takes a subscription add's partner discount
 *  off its first invoice: `duration: once`, the row's discount_cents off, one
 *  redemption, made once per row (couponKey). Throws when the start named no
 *  list parts (openCheckout then closes the row: 503). */
async function firstInvoiceCoupon(
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: CheckedInput,
): Promise<{ list: { placeCents: number; planCents: number }; coupon: string }> {
  const list = input.listParts;
  const discountCents = row.discount_cents ?? 0;
  if (!list || discountCents <= 0) throw new Error("place_create: no list parts or discount for the coupon");
  const coupon = await stripe("POST", "coupons", firstInvoiceCouponParams(row), { idempotencyKey: couponKey(row.id) });
  const id = String(coupon.id ?? "");
  if (!id) throw new Error("coupon: no id");
  return { list, coupon: id };
}

/** The coupon's parameters, fixed by the row so a retry sends the same ones. Pure. */
export function firstInvoiceCouponParams(row: Pick<PlaceCreateRow, "id" | "partner_code" | "discount_cents">): Record<string, unknown> {
  return {
    amount_off: toStripeAmount(row.discount_cents ?? 0, PLACE_CREATE_CURRENCY),
    currency: PLACE_CREATE_CURRENCY,
    duration: "once",
    max_redemptions: 1,
    name: `Partner code ${row.partner_code ?? ""}`.trim().slice(0, 40),
    metadata: { row_id: row.id, partner_code: row.partner_code ?? "" },
  };
}

// ── The free create's door (C1) ──────────────────────────────────────────

/** consumer-place-create's answer for a NEW google_place_id while
 *  Creation charges: 402 with the price, nothing spent; null when free. */
export function paymentRequired(config: { paid: boolean; priceCents: number }): StartAnswer | null {
  if (!config.paid) return null;
  return {
    status: 402,
    body: {
      ok: false,
      code: "payment_required",
      error: "Adding a place to Mesita is paid.",
      price_cents: config.priceCents,
      currency: PLACE_CREATE_CURRENCY,
    },
  };
}

// ── The caller's address ─────────────────────────────────────────────────

/** The client address as the platform's edge saw it (charge.ts probed this
 *  live, MESITA-3535: cf-connecting-ip, then x-real-ip; x-forwarded-for is
 *  whatever the client wrote, so it is never read). */
export function clientIp(headers: Headers): string {
  // "unknown" means the edge named no address: callers refuse it instead of
  // sharing one bucket among everyone without one (MESITA-6184).
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** A keyed hash of the address, so place_create_ip_hits never holds it in clear. */
export async function ipKeyOf(serviceKey: string, ip: string): Promise<string> {
  const keyBytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`place-create-ip:${serviceKey}`)),
  );
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}
