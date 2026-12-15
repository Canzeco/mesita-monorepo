// The Connect receiver's event and answer shapes (MESITA-3305), split out of
// connect-events.ts (MESITA-7039): the handled types, the event, the
// dependencies and the two answers every handler gives.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

export const CONNECT_EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "account.updated",
  // MESITA-3568: an in-app card part (Pay at the table) settles by its
  // PaymentIntent. Pato enables these three on the Connect endpoint.
  "payment_intent.succeeded",
  "payment_intent.canceled",
  "payment_intent.payment_failed",
  // MESITA-3856: a guest card held for the waiter (manual capture).
  "payment_intent.amount_capturable_updated",
] as const;

// ── The event ──────────────────────────────────────────────────────────────

export type ConnectEvent = {
  id: string;
  type: string;
  account?: string;
  livemode?: boolean;
  created?: number;
  data?: { object?: Record<string, unknown> };
};

export function isConnectEvent(v: unknown): v is ConnectEvent {
  const e = v as ConnectEvent | null;
  return !!e && typeof e === "object" && typeof e.id === "string" && e.id.startsWith("evt_") && typeof e.type === "string";
}

export type EventAnswer = { status: number; body: Record<string, unknown> };

export type EventDeps = {
  admin: SupabaseClient;
  /** Mesita's own key: a disputed charge is read with the place's account
   *  as Stripe-Account. */
  stripe: StripeCall;
  /** The key's universe; an event from the other one is acknowledged and ignored. */
  livemode: boolean;
  /** The clock the replay guard's window reads; Date.now() when unset. */
  nowMs?: number;
};

export function ignored(reason: string): EventAnswer {
  return { status: 200, body: { ok: true, ignored: reason } };
}

export function failed(event: ConnectEvent, code: string, error: string): EventAnswer {
  return { status: 500, body: { ok: false, code: "settle_failed", reason: code, event_id: event.id, account: event.account ?? null, error } };
}
