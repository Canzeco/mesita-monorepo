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
// the `premier_subscriptions` flag, off): Standard / Premier is shown at
// every add, Standard first. Premier is ONE Checkout in mode
// `subscription`: the one-time Standard line plus the yearly Premier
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
// subscription of a place that has already being added"): Standard and
// Premier at add take it; an upgrade or renewal of a place already added refuses
// it (premier/subscription-start.ts, `partner_codes_off`). On a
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
//
// The machine lives in six modules (MESITA-7025): this one holds the store,
// the catalog, the return poll, the sweep, the guest's view and the start;
// place-create-row.ts the row, its products and the store's contract;
// place-create-session.ts the Checkout and Stripe's keys;
// place-create-moves.ts the moves, the settle and the create;
// place-create-plan.ts the plan; place-create-refunds.ts the refunds.

import { type PlatformPrices, platformPricesFrom, premierPackCentsFor } from "../pricing/platform-prices.ts";
import { type CatalogPrice, type CatalogRead, keyNotConfigured } from "../pricing/stripe-catalog.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { toStripeAmount } from "../wallet/money.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { createMinimalPlace } from "./create-place.ts";
import { findPlaceByGooglePlaceId } from "./google-ids.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isPlaceBuilding, isPlaceOpenable } from "./place-state.ts";
import { MIN_CHARGE_CENTS } from "../wallet/money.ts";
import {
  discountedLines,
  partnerAnswerFields,
  startCodeRefusal,
  partnerCodeSent,
  partnerPrice,
  type StartPartnerCode,
} from "../partners/code.ts";
import { commissionStep } from "../partners/commission.ts";
import { fromPlaceCreate } from "../partners/commission-rules.ts";
import { type AddStep, flowDoor, recordStep, supabaseFunnel } from "./add-funnel.ts";
import { subscriptionLine } from "../premier/subscription-checkout.ts";
import { subscriptionEventStore } from "../premier/premier-subscriptions.ts";
import {
  logEvent,
  MAX_OPEN_PER_GUEST,
  type OpenArgs,
  PLACE_CREATE_CURRENCY,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceCreateStatus,
  placeCreateParts,
  type PlaceDeps,
  type PlanMode,
  type PlanStatus,
  type PlanTier,
  isSubscriptionRow,
  renewsOn,
  stepCommission,
  STUCK_CREATE_MS,
} from "./place-create-row.ts";
import { checkoutKey, couponKey, placeCreateCheckoutParams, readPlaceCreateSession, returnUrls, sessionExpiresSec } from "./place-create-session.ts";
import { cancelOpen, claimAndCreate, claimCreate, expireOpen, markPaid, reclaimStuck, runCreate, settleOpen } from "./place-create-moves.ts";
import { advancePlan, startPlanAfterCreate } from "./place-create-plan.ts";
import { refundRow } from "./place-create-refunds.ts";

const ROW_COLUMNS =
  "id, consumer_id, google_place_id, name, amount_cents, currency, livemode, status, checkout_session_id, payment_intent_id, stripe_charge_id, stripe_refund_id, expires_at, paid_at, claimed_at, create_attempts, refund_attempts, refund_reason, refunded_at, place_id, created_at, plan_tier, place_amount_cents, plan_amount_cents, plan_status, plan_grant_attempts, plan_granted_at, plan_refund_code, plan_refund_id, plan_refunded_at, partner_code, list_amount_cents, discount_cents, funnel_flow_id, plan_mode, stripe_subscription_id, anonymous";

// ── The store ────────────────────────────────────────────────────────────

const TABLE = "place_creation_payments";

/** The add-funnel step a move to this status writes (MESITA-6390). */
const FUNNEL_STEP_ON: Partial<Record<PlaceCreateStatus, AddStep>> = {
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

export function supabasePlaceDeps(admin: SupabaseClient): PlaceDeps {
  const paymentOf = async (placeId: string): Promise<string | null> => {
    const { data, error } = await admin.from("places").select("creation_payment_id").eq("id", placeId).maybeSingle();
    if (error) throw new Error(`places lookup failed: ${error.message}`);
    return (data as { creation_payment_id?: string | null } | null)?.creation_payment_id ?? null;
  };
  return {
    async findPlace(googlePlaceId) {
      const found = await findPlaceByGooglePlaceId(admin, googlePlaceId);
      if (!found) return null;
      return { id: found.id, slug: found.slug, creation_payment_id: await paymentOf(found.id), state: found.state };
    },
    paymentOf,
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

// ── What Stripe says after the sale (MESITA-5672) ────────────────────────

/** The row a PaymentIntent paid. */
export async function placeCreateByPaymentIntent(admin: SupabaseClient, paymentIntent: string): Promise<PlaceCreateRow | null> {
  const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("payment_intent_id", paymentIntent).limit(1);
  if (error) throw new Error(`place_create_by_pi: ${error.message}`);
  return ((data ?? []) as PlaceCreateRow[])[0] ?? null;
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

type PlaceCreateView = {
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
    /** The `genesis_premier_plans` flag. The add sells the place with or
     *  without Premier whatever it says (MESITA-6697). */
    plansOn: boolean;
    /** MESITA-6466, the `premier_subscriptions` flag: on, Premier is a
     *  yearly subscription (one Checkout in mode subscription); a partner
     *  code takes its 20% off the first invoice (MESITA-6577). Absent or
     *  off: a one-time payment. */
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
  /** MESITA-6466: the stored yearly Premier Price for the saved amount
   *  (subscription starts only). A miss or a failed read still opens the
   *  Checkout: recurring price_data, with a `catalog_price_missing` line. */
  planCatalog?: (tier: 1 | 2, cents: number) => Promise<CatalogRead>;
  nowMs: number;
};

type StartInput = {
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

/** A place Mesita holds opens: no Checkout and no row. One it does not list
 *  (paused, archived) is not opened (MESITA-6182), and the guest is told why. */
export function heldPlaceAnswer(found: { id: string; slug: string; state?: string }): StartAnswer {
  if (found.state !== undefined && !isPlaceOpenable(found.state)) {
    return refuse("place_not_listed", "This place isn't available on Mesita right now.");
  }
  const place = isPlaceBuilding(found.state)
    ? { id: found.id, slug: found.slug, building: true }
    : { id: found.id, slug: found.slug };
  return { status: 200, body: { ok: true, exists: true, place } };
}

/** consumer-place-create-start, past auth and parsing. */
export async function startPlaceCreate(deps: StartDeps, raw: StartInput): Promise<StartAnswer> {
  const { config } = deps;
  const input: CheckedInput = { ...raw, code: null };
  if (!config.createOnOpen) return refuse("create_off", "Adding places to Mesita is off right now.");

  // F4: a place Mesita holds opens, no Checkout and no row.
  const found = await deps.places.findPlace(input.googlePlaceId);
  if (found) return heldPlaceAnswer(found);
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
  // MESITA-6466: the yearly line charges the stored Premier Price, as the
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
function firstInvoiceCouponParams(row: Pick<PlaceCreateRow, "id" | "partner_code" | "discount_cents">): Record<string, unknown> {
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

/** The client address as the platform's edge saw it (probed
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
