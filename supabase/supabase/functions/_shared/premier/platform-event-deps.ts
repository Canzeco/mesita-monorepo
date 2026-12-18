// The webhook-stripe-platform-event receiver's dependencies and its two
// plain answers (MESITA-5672). Split from platform-events.ts (MESITA-7048).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ConnectEvent, EventAnswer } from "../wallet/connect-event-shape.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { PlaceCreateDb, PlaceDeps } from "../places/place-create-row.ts";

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
};

export function ignored(reason: string): EventAnswer {
  return { status: 200, body: { ok: true, ignored: reason } };
}

export function failed(event: { id: string }, reason: string, error: string): EventAnswer {
  return { status: 500, body: { ok: false, code: "settle_failed", reason, event_id: event.id, error } };
}
