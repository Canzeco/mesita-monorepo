// THE ONE WRITER of public.premier_subscriptions (MESITA-6461 reserved it,
// MESITA-6462 writes it first). Every module that changes a row goes through
// here: the checkout doors (subscription-checkout.ts) today, the webhook
// handlers (C8) and admin-premier-ops (C10) next. Reads are free.
//
// What the doors write, all of it reservations:
//   insert   a pending_checkout row before any Stripe call; the partial
//            unique index premier_subscriptions_one_active refuses a second
//            active row for the place (23505 → `conflict`), so two starts at
//            once never both reach Stripe
//   session  the Checkout's cs_… once Stripe answers; back to
//            pending_checkout when the row was `unknown`
//   unknown  the Stripe call timed out or failed with no verdict: the row
//            still counts as active until a reconcile finds its session
//   release  delete a reservation whose Checkout never opened, expired or
//            was refused (only from pending_checkout or unknown, so a row the
//            webhook moved on is never touched)
//
// The store is an interface so the door's tests run on an in-memory twin.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readCustomer } from "./boost.ts";

export const SUBSCRIPTIONS_TABLE = "premier_subscriptions";

export type SubscriptionStatus =
  | "pending_checkout"
  | "pending_scheduled"
  | "unknown"
  | "active"
  | "past_due"
  | "scheduled"
  | "canceled"
  | "refunded_duplicate";

/** The statuses premier_active(place_id) and the one-active index count. */
export const ACTIVE_STATUSES: readonly SubscriptionStatus[] = ["pending_checkout", "unknown", "active", "past_due"];

/** A row the doors may release: a reservation, never a live subscription. */
export const RESERVATION_STATUSES: readonly SubscriptionStatus[] = ["pending_checkout", "unknown"];

export type SubscriptionRow = {
  id: string;
  place_id: string;
  payer_id: string | null;
  tier: 1 | 2;
  status: SubscriptionStatus;
  stripe_subscription_id: string | null;
  stripe_checkout_session_id: string | null;
  flow_id: string | null;
  expires_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  livemode: boolean;
  created_at: string;
};

export const SUBSCRIPTION_COLUMNS =
  "id, place_id, payer_id, tier, status, stripe_subscription_id, stripe_checkout_session_id, flow_id, expires_at, current_period_end, cancel_at_period_end, livemode, created_at";

export type NewReservation = {
  placeId: string;
  payerId: string;
  tier: 1 | 2;
  flowId: string;
  expiresAt: string;
  livemode: boolean;
};

/** What the door reads and writes; `subscriptionStore` is the real one. */
export type SubscriptionStore = {
  /** The place's one active row (ACTIVE_STATUSES), or null. Throws. */
  activeRow(placeId: string): Promise<SubscriptionRow | null>;
  /** A pending_checkout row, or `conflict` when the place already has an
   *  active row (the unique index). Throws on any other failure. */
  insertReservation(r: NewReservation): Promise<{ ok: true; row: SubscriptionRow } | { ok: false; conflict: true }>;
  /** Writes the Checkout's id onto a reservation still pending_checkout or
   *  unknown (→ pending_checkout); false when the row moved on or is gone. */
  setSession(id: string, sessionId: string, expiresAt: string | null): Promise<boolean>;
  /** pending_checkout → unknown. Throws. */
  markUnknown(id: string): Promise<void>;
  /** Deletes a reservation still pending_checkout or unknown. Throws. */
  release(id: string): Promise<boolean>;
  /** The end of the place's last one-time Premier year still to run
   *  (place_manual_premier), or null. Throws. */
  packEndsAt(placeId: string): Promise<string | null>;
  /** The payer's Stripe customer in this mode, if one exists. */
  customerOf(payerId: string, livemode: boolean): Promise<string | null>;
};

/** The store on the database. */
export function subscriptionStore(admin: SupabaseClient): SubscriptionStore {
  return {
    async activeRow(placeId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("place_id", placeId)
        .in("status", ACTIVE_STATUSES as string[])
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
      return (data as SubscriptionRow | null) ?? null;
    },

    async insertReservation(r) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .insert({
          place_id: r.placeId,
          payer_id: r.payerId,
          tier: r.tier,
          status: "pending_checkout",
          flow_id: r.flowId,
          expires_at: r.expiresAt,
          livemode: r.livemode,
        })
        .select(SUBSCRIPTION_COLUMNS)
        .single();
      if (error) {
        if (error.code === "23505") return { ok: false, conflict: true };
        throw new Error(`premier_subscriptions insert: ${error.message}`);
      }
      return { ok: true, row: data as SubscriptionRow };
    },

    async setSession(id, sessionId, expiresAt) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .update({ stripe_checkout_session_id: sessionId, status: "pending_checkout", ...(expiresAt ? { expires_at: expiresAt } : {}) })
        .eq("id", id)
        .in("status", RESERVATION_STATUSES as string[])
        .select("id");
      if (error) throw new Error(`premier_subscriptions session: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async markUnknown(id) {
      const { error } = await admin
        .from("premier_subscriptions")
        .update({ status: "unknown" })
        .eq("id", id)
        .eq("status", "pending_checkout");
      if (error) throw new Error(`premier_subscriptions unknown: ${error.message}`);
    },

    async release(id) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .delete()
        .eq("id", id)
        .in("status", RESERVATION_STATUSES as string[])
        .select("id");
      if (error) throw new Error(`premier_subscriptions release: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async packEndsAt(placeId) {
      const nowIso = new Date().toISOString();
      const { data, error } = await admin
        .from("place_manual_premier")
        .select("starts_at, ends_at")
        .eq("place_id", placeId)
        .gt("ends_at", nowIso)
        .order("ends_at", { ascending: false })
        .limit(10);
      if (error) throw new Error(`place_manual_premier read: ${error.message}`);
      // A zero-length row (an ended queued one) counts only for replay.
      const live = ((data ?? []) as { starts_at: string; ends_at: string }[]).filter((r) => Date.parse(r.ends_at) > Date.parse(r.starts_at));
      return live[0]?.ends_at ?? null;
    },

    customerOf(payerId, livemode) {
      return readCustomer(admin, payerId, livemode);
    },
  };
}
