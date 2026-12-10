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
// What the renewal control writes (MESITA-6468, renewal-control.ts):
//   renewal   sync above, from Stripe's answer to cancel_at_period_end
//   take-over a pending_scheduled row (the owner's take-over Checkout; its
//             own one-per-place index, not counted as active), its session,
//             and expire above for one that ended
//
// What admin-premier-ops writes (MESITA-6465), an operator's hand:
//   release   expire above, after Stripe says the Checkout was not paid
//   resync    sync above, from the subscription read back from Stripe
//   override  premier_subscription_set_override: the tier a live row grants
//             until a date, the level recomputed and the audit row written
//             in one transaction
//
// The stores are interfaces so the tests run on in-memory twins.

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

export type NewReservation = {
  placeId: string;
  payerId: string;
  tier: 1 | 2;
  flowId: string;
  expiresAt: string;
  livemode: boolean;
  /** MESITA-6467: the caller's upgrade flow, only when upgrade_flow_check
   *  said ok; its move to active writes upgrade_paid (a trigger). */
  funnelFlowId?: string | null;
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
          funnel_flow_id: r.funnelFlowId ?? null,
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

// ── The renewal control (MESITA-6468) ──────────────────────────────────────

/** The statuses the renewal control reads for a place: the paid row and an
 *  owner's take-over (pending or scheduled). */
export const CONTROL_STATUSES: readonly SubscriptionStatus[] = ["active", "past_due", "scheduled", "pending_scheduled"];

/** What renewal-control.ts reads and writes. */
export type RenewalStore = Pick<SubscriptionEventStore, "sync" | "expire"> & {
  /** The place's rows in CONTROL_STATUSES. Throws. */
  placeRows(placeId: string): Promise<SubscriptionRow[]>;
  /** A pending_scheduled row, or `conflict` when the place already has one
   *  (premier_subscriptions_one_pending_scheduled). Throws on anything else. */
  insertTakeOver(r: Omit<NewReservation, "funnelFlowId">): Promise<{ ok: true; row: SubscriptionRow } | { ok: false; conflict: true }>;
  /** The Checkout's id onto a row still pending_scheduled; false when it
   *  moved on or is gone. */
  setTakeOverSession(id: string, sessionId: string): Promise<boolean>;
};

/** The renewal store on the database. */
export function renewalStore(admin: SupabaseClient): RenewalStore {
  const events = subscriptionEventStore(admin);
  return {
    sync: events.sync,
    expire: events.expire,

    async placeRows(placeId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("place_id", placeId)
        .in("status", CONTROL_STATUSES as string[]);
      if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
      return (data ?? []) as SubscriptionRow[];
    },

    async insertTakeOver(r) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .insert({
          place_id: r.placeId,
          payer_id: r.payerId,
          tier: r.tier,
          status: "pending_scheduled",
          flow_id: r.flowId,
          expires_at: r.expiresAt,
          livemode: r.livemode,
        })
        .select(SUBSCRIPTION_COLUMNS)
        .single();
      if (error) {
        if (error.code === "23505") return { ok: false, conflict: true };
        throw new Error(`premier_subscriptions take-over insert: ${error.message}`);
      }
      return { ok: true, row: data as SubscriptionRow };
    },

    async setTakeOverSession(id, sessionId) {
      const { data, error } = await admin
        .from("premier_subscriptions")
        .update({ stripe_checkout_session_id: sessionId })
        .eq("id", id)
        .eq("status", "pending_scheduled")
        .select("id");
      if (error) throw new Error(`premier_subscriptions take-over session: ${error.message}`);
      return (data ?? []).length > 0;
    },
  };
}

// ── admin-premier-ops (MESITA-6465) ────────────────────────────────────────

/** One row as Admin › Pricing's Premier subscriptions card shows it. */
export type AdminSubscriptionRow = SubscriptionRow & {
  starts_at: string | null;
  updated_at: string;
  stripe_refund_id: string | null;
  tier_override: 1 | 2 | null;
  tier_override_until: string | null;
  place_name: string | null;
  place_tier: number | null;
};

const ADMIN_COLUMNS = `${SUBSCRIPTION_COLUMNS}, starts_at, updated_at, stripe_refund_id, tier_override, tier_override_until, places(name, premier_tier)`;

/** premier_subscription_set_override's answer. */
export type OverrideResult = {
  outcome: "set" | "cleared" | "unknown_row" | "not_live" | "bad_until";
  row_id?: string;
  place_id?: string;
  status?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  place_tier?: number;
};

/** What admin-premier-ops reads and writes, on top of the event store. */
export type AdminOpsStore = SubscriptionEventStore & {
  /** The place's rows (newest first), or the newest rows of every place. */
  list(placeId: string | null, limit: number): Promise<AdminSubscriptionRow[]>;
  /** Sets (tier 1 | 2) or clears (null) a live row's override; writes the
   *  audit row in the same transaction. */
  setOverride(rowId: string, tier: 1 | 2 | null, until: string | null, actor: string, note: string | null): Promise<OverrideResult>;
};

/** The admin store on the database. */
export function adminOpsStore(admin: SupabaseClient): AdminOpsStore {
  return {
    ...subscriptionEventStore(admin),

    async list(placeId, limit) {
      let q = admin.from("premier_subscriptions").select(ADMIN_COLUMNS);
      if (placeId) q = q.eq("place_id", placeId);
      const { data, error } = await q.order("updated_at", { ascending: false }).limit(limit);
      if (error) throw new Error(`premier_subscriptions list: ${error.message}`);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => {
        const place = (r.places ?? null) as { name?: string | null; premier_tier?: number | null } | null;
        const { places: _places, ...rest } = r;
        return { ...rest, place_name: place?.name ?? null, place_tier: place?.premier_tier ?? null } as AdminSubscriptionRow;
      });
    },

    async setOverride(rowId, tier, until, actor, note) {
      const { data, error } = await admin.rpc("premier_subscription_set_override", {
        p_row_id: rowId,
        p_tier: tier,
        p_until: until,
        p_actor: actor,
        p_note: note,
      });
      if (error) throw new Error(`premier_subscription_set_override: ${error.message}`);
      return data as OverrideResult;
    },
  };
}
