// THE ONE WRITER of public.premier_subscriptions (MESITA-6461 reserved it,
// MESITA-6462 writes it first). Every module that changes a row goes through
// here: the webhook handlers and the cron net. Reads are free. The start
// doors are gone (MESITA-7311); the whole path is leaving (MESITA-7304).
//
// What the webhook handlers and the cron net write (MESITA-6463), through
// SQL so each step is one transaction:
//   sync      premier_subscription_sync: lock the row FOR UPDATE, rewrite it
//             from what Stripe says now, recompute the place's level
//   duplicate premier_subscription_mark_duplicate: refunded_duplicate and
//             the refund id together, after the refund
//   expire    delete a reservation whose Checkout expired (pending_checkout,
//             unknown or pending_scheduled), only while it names that session
//   renewal   cancel_at_period_end on, after Stripe took it (a payer closing
//             the account)
//
// The stores are interfaces so the tests run on in-memory twins.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readCustomer } from "./boost.ts";

type SubscriptionStatus =
  | "pending_checkout"
  | "pending_scheduled"
  | "unknown"
  | "active"
  | "past_due"
  | "scheduled"
  | "canceled"
  | "refunded_duplicate";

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

/** What Stripe says of one subscription now, as premier_subscription_sync
 *  takes it. `keep`: Stripe's state is none of ours yet (incomplete). */
export type StripeState = {
  subscription_id: string | null;
  session_id: string | null;
  status: "active" | "past_due" | "scheduled" | "canceled" | "keep";
  tier: 1 | 2 | null;
  starts_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  place_id: string | null;
  payer_id: string | null;
  livemode: boolean;
  adopt: boolean;
};

/** premier_subscription_sync's answer. */
export type SyncResult = {
  outcome: "synced" | "unknown_row" | "metadata_mismatch" | "subscription_mismatch" | "terminal" | "duplicate";
  from?: string | null;
  to?: string;
  tier_from?: number | null;
  tier_to?: number | null;
  place_id?: string;
  other_id?: string;
  status?: string;
  row_place_id?: string;
  row_payer_id?: string | null;
  row_subscription_id?: string;
  released_session_id?: string | null;
  adopted?: boolean;
};

/** Reservation statuses a Checkout's expiry deletes. */
export const EXPIRABLE_STATUSES: readonly SubscriptionStatus[] = ["pending_checkout", "unknown", "pending_scheduled"];

/** What the webhook handlers and the cron net read and write. */
export type SubscriptionEventStore = {
  byId(id: string): Promise<SubscriptionRow | null>;
  bySubscription(subscriptionId: string): Promise<SubscriptionRow | null>;
  bySession(sessionId: string): Promise<SubscriptionRow | null>;
  sync(rowId: string, state: StripeState): Promise<SyncResult>;
  markDuplicate(rowId: string, refundId: string | null, state: StripeState): Promise<{ outcome: string }>;
  /** Deletes a reservation (EXPIRABLE_STATUSES) still naming this session,
   *  or naming none. */
  expire(rowId: string, sessionId: string | null): Promise<boolean>;
  /** Reservations past their Checkout (expires_at before `expiredBefore`)
   *  and `unknown` rows older than `unknownBefore`, in this mode. */
  dueReservations(expiredBefore: string, unknownBefore: string, livemode: boolean, limit: number): Promise<SubscriptionRow[]>;
  /** The payer's rows that still renew (active, past_due, scheduled). */
  renewingOf(payerId: string): Promise<SubscriptionRow[]>;
  renewalOff(id: string): Promise<void>;
  customerOf(payerId: string, livemode: boolean): Promise<string | null>;
  /** MESITA-6481: the place holds an owner's take-over (scheduled or
   *  pending_scheduled). Absent, the webhook assumes one may exist and never
   *  turns a renewal back on. Throws. */
  hasTakeOver?(placeId: string): Promise<boolean>;
  /** MESITA-6601: the place's live rows (active, past_due), the ones an
   *  owner's take-over going live retires. Absent, the webhook cancels
   *  nothing at Stripe for them. Throws. */
  liveRowsOf?(placeId: string): Promise<SubscriptionRow[]>;
};

/** The event store on the database. */
export function subscriptionEventStore(admin: SupabaseClient): SubscriptionEventStore {
  const one = async (column: string, value: string) => {
    const { data, error } = await admin.from("premier_subscriptions").select(SUBSCRIPTION_COLUMNS).eq(column, value).maybeSingle();
    if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
    return (data as SubscriptionRow | null) ?? null;
  };
  return {
    byId: (id) => one("id", id),
    bySubscription: (sub) => one("stripe_subscription_id", sub),
    bySession: (cs) => one("stripe_checkout_session_id", cs),

    async sync(rowId, state) {
      const { data, error } = await admin.rpc("premier_subscription_sync", { p_row_id: rowId, p_stripe: state });
      if (error) throw new Error(`premier_subscription_sync: ${error.message}`);
      return data as SyncResult;
    },

    async markDuplicate(rowId, refundId, state) {
      const { data, error } = await admin.rpc("premier_subscription_mark_duplicate", { p_row_id: rowId, p_refund_id: refundId, p_stripe: state });
      if (error) throw new Error(`premier_subscription_mark_duplicate: ${error.message}`);
      return data as { outcome: string };
    },

    async expire(rowId, sessionId) {
      let q = admin
        .from("premier_subscriptions")
        .delete()
        .eq("id", rowId)
        .in("status", EXPIRABLE_STATUSES as string[]);
      if (sessionId && !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return false;
      q = sessionId ? q.or(`stripe_checkout_session_id.is.null,stripe_checkout_session_id.eq.${sessionId}`) : q;
      const { data, error } = await q.select("id");
      if (error) throw new Error(`premier_subscriptions expire: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async dueReservations(expiredBefore, unknownBefore, livemode, limit) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("livemode", livemode)
        .or(
          `and(status.in.(pending_checkout,pending_scheduled),expires_at.lt.${expiredBefore}),and(status.eq.unknown,created_at.lt.${unknownBefore})`,
        )
        .order("created_at", { ascending: true })
        .limit(limit);
      if (error) throw new Error(`premier_subscriptions due: ${error.message}`);
      return (data ?? []) as SubscriptionRow[];
    },

    async renewingOf(payerId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("payer_id", payerId)
        .in("status", ["active", "past_due", "scheduled"])
        .eq("cancel_at_period_end", false);
      if (error) throw new Error(`premier_subscriptions payer read: ${error.message}`);
      return (data ?? []) as SubscriptionRow[];
    },

    async renewalOff(id) {
      const { error } = await admin.from("premier_subscriptions").update({ cancel_at_period_end: true }).eq("id", id);
      if (error) throw new Error(`premier_subscriptions renewal: ${error.message}`);
    },

    customerOf(payerId, livemode) {
      return readCustomer(admin, payerId, livemode);
    },

    async hasTakeOver(placeId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select("id")
        .eq("place_id", placeId)
        .in("status", ["scheduled", "pending_scheduled"])
        .limit(1);
      if (error) throw new Error(`premier_subscriptions take-over read: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async liveRowsOf(placeId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("place_id", placeId)
        .in("status", ["active", "past_due"]);
      if (error) throw new Error(`premier_subscriptions live read: ${error.message}`);
      return (data ?? []) as SubscriptionRow[];
    },
  };
}
