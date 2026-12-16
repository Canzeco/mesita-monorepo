// The webhook-stripe-platform-event receiver's dependencies and its two
// plain answers (MESITA-5672). Split from platform-events.ts (MESITA-7048).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ConnectEvent, EventAnswer } from "../wallet/connect-event-shape.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { PlaceCreateDb, PlaceDeps } from "../places/place-create-row.ts";
import { subscriptionEventStore, type SubscriptionEventStore } from "./premier-subscriptions.ts";
import { premierNoticeSender, type PremierNoticeSender, premierTakeOverSender, type PremierTakeOverSender } from "./subscription-notices.ts";
import type { SubDeps } from "./subscription-apply.ts";

/** A Stripe event; the same envelope on either account. */
export type PlatformEvent = ConnectEvent;

export type PlatformDeps = {
  admin: SupabaseClient;
  /** Mesita's own key, the one that opened the Checkout. */
  stripe: StripeCall;
  /** The key's universe; an event from the other one is acknowledged and ignored. */
  livemode: boolean;
  nowMs: number;
  placeDb: PlaceCreateDb;
  places: PlaceDeps;
  /** Runs a place's create past the answer, as the return poll does. */
  background: (p: Promise<unknown>) => void;
  /** Mesita's own account in the payments universe (PAYMENTS_STRIPE_MODE),
   *  where a voucher charge's ApplicationFee lives (MESITA-5839). null or
   *  absent: that key is not set, and a payments event answers 503. */
  payments?: { stripe: StripeCall; livemode: boolean } | null;
  /** premier_subscriptions' event store (MESITA-6463); absent, the real one
   *  on `admin`. */
  subs?: SubscriptionEventStore;
  /** Who is told of a failed Premier renewal (MESITA-6472); absent, the real
   *  sender on `admin`. */
  notices?: PremierNoticeSender;
  /** Who is offered a guest's ended Premier (MESITA-6479); absent, the real
   *  sender on `admin`. */
  takeOver?: PremierTakeOverSender;
};

export function subDeps(deps: PlatformDeps): SubDeps {
  return {
    subs: deps.subs ?? subscriptionEventStore(deps.admin),
    stripe: deps.stripe,
    livemode: deps.livemode,
    nowMs: deps.nowMs,
    notices: deps.notices ?? premierNoticeSender(deps.admin),
    takeOver: deps.takeOver ?? premierTakeOverSender(deps.admin),
  };
}

export function ignored(reason: string): EventAnswer {
  return { status: 200, body: { ok: true, ignored: reason } };
}

export function failed(event: { id: string }, reason: string, error: string): EventAnswer {
  return { status: 500, body: { ok: false, code: "settle_failed", reason, event_id: event.id, error } };
}
