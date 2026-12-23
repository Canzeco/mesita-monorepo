// The paid add's store (MESITA-5180): the one writer of
// place_creation_payments, every move a conditional UPDATE, and what the
// shared create needs from the database. The machine's map is in
// place-create-payment.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { createMinimalPlace } from "./create-place.ts";
import { findPlaceByGooglePlaceId } from "./google-ids.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isPlaceBuilding } from "./place-state.ts";
import { commissionStep } from "../partners/commission.ts";
import { fromPlaceCreate } from "../partners/commission-rules.ts";
import { type AddStep, flowDoor, recordStep, supabaseFunnel } from "./add-funnel.ts";
import {
  MAX_OPEN_PER_GUEST,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceCreateStatus,
  type PlaceDeps,
} from "./place-create-row.ts";

const ROW_COLUMNS =
  "id, consumer_id, google_place_id, name, amount_cents, currency, livemode, status, checkout_session_id, payment_intent_id, stripe_charge_id, stripe_refund_id, expires_at, paid_at, claimed_at, create_attempts, refund_attempts, refund_reason, refunded_at, place_id, created_at, plan_tier, place_amount_cents, plan_amount_cents, plan_status, plan_grant_attempts, plan_granted_at, plan_refund_code, plan_refund_id, plan_refunded_at, partner_code, list_amount_cents, discount_cents, funnel_flow_id, anonymous";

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
      // The verdict runs again here (F8): the create core applies Categories'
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
  };
}

// ── What Stripe says after the sale (MESITA-5672) ────────────────────────

/** The row a PaymentIntent paid. */
export async function placeCreateByPaymentIntent(admin: SupabaseClient, paymentIntent: string): Promise<PlaceCreateRow | null> {
  const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("payment_intent_id", paymentIntent).limit(1);
  if (error) throw new Error(`place_create_by_pi: ${error.message}`);
  return ((data ?? []) as PlaceCreateRow[])[0] ?? null;
}
