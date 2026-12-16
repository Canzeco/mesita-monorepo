// The push policy (MESITA-5697; Genesis L3, point 36): which events send a
// push is configuration, one on/off switch per event type.
//
// THE one reader of public.app_config.notifications_config. The stored blob
// is { "<event type>": true | false }. The event types and their defaults are
// this file; a key the blob does not hold, or holds as anything that is not
// true or false, reads its default, so the reader answers the spec's table
// before any save.
//
// The switches decide the PUSH on iOS and Android only. The in-app
// notification list shows every event, whatever its switch says: a sender
// writes the Me › Notifications row first and asks pushAllowed only before it
// reaches for the phone.
//
// The admin console flips the switches through the `notifications` section of
// admin-config-update (_shared/admin/config-section-notifications.ts).
// Nothing is cached, so a saved switch decides the next push.
//
// Adding an event type: one entry in PUSH_EVENTS with its default. An event
// with no entry of its own is `other`.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type PushEventInfo = {
  /** The event, in the console's words. */
  label: string;
  /** Whether it sends a push when nothing is stored for it. */
  default: boolean;
};

/** Every event type that has a switch, in the order the console lists them. */
export const PUSH_EVENTS = {
  voucher_principal_credited: {
    label: "Voucher bought: principal credited",
    default: true,
  },
  bonus_credited: {
    label: "Bonus credited",
    default: true,
  },
  bill_payment_completed: {
    label: "Bill payment completed",
    default: true,
  },
  reservation_made: {
    label: "Reservation made",
    default: true,
  },
  // A cancellation by the place is a finished reservation.
  reservation_finished: {
    label: "Reservation finished: confirmed, declined, expired, cancelled by the place",
    default: true,
  },
  // Not a row of the spec's table: the guest has to act, so it has its own
  // switch, on.
  reservation_needs_answer: {
    label: "Reservation needs the guest's answer: counter-offer, change proposed",
    default: true,
  },
  // MESITA-6471: a Premier year renews in seven days; the guest who
  // controls its renewal can still turn it off, so it is on.
  premier_renewal_reminder: {
    label: "Premier renews in seven days",
    default: true,
  },
  // MESITA-6472: the payer of a Premier subscription is told when a renewal
  // payment fails and when Stripe's retries run out.
  premier_billing: {
    label: "Premier renewal failed or ended",
    default: true,
  },
  // MESITA-6545: a place's team hears about a bid sent to it, three times
  // (new, halfway down, last 5 minutes); each member's own New bid switch is
  // _shared/business/team-push.ts.
  bid_team: {
    label: "Bids: a place's team hears about a bid (new, halfway down, last 5 minutes)",
    default: true,
  },
  // MESITA-6767: the guest who bid hears how it ended: accepted (the won
  // bid's credit push), card declined at Accept, or expired.
  bid_guest: {
    label: "Bids: the guest hears how their bid ended (accepted, card declined, expired)",
    default: true,
  },
  // MESITA-7124: a place's Commerce account ended: the guests whose credit
  // there is locked, the place's owner and editors, and its guarantor.
  commerce_ended: {
    label: "Commerce account ended: the guests with credit there, the place's team and its guarantor",
    default: true,
  },
  // MESITA-7131: what Mesita pays a guest in their bank.
  guest_payouts: {
    label: "Refunds: the restaurant paid, the money was paid, it came back, the bank account changed",
    default: true,
  },
  other: {
    label: "Likes, feed activity and everything else",
    default: false,
  },
} as const satisfies Record<string, PushEventInfo>;

export type PushEventType = keyof typeof PUSH_EVENTS;

export const PUSH_EVENT_TYPES = Object.keys(PUSH_EVENTS) as PushEventType[];

export type PushSwitches = Record<PushEventType, boolean>;

/** Whether a name is an event type with a switch of its own. */
export function isPushEventType(name: string): name is PushEventType {
  return Object.hasOwn(PUSH_EVENTS, name);
}

/** The stored blob as every event type's switch: the stored true or false,
 *  else the default. */
export function pushSwitchesFrom(raw: unknown): PushSwitches {
  const stored = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = {} as PushSwitches;
  for (const type of PUSH_EVENT_TYPES) {
    const value = Object.hasOwn(stored, type) ? stored[type] : undefined;
    out[type] = typeof value === "boolean" ? value : PUSH_EVENTS[type].default;
  }
  return out;
}

/** Every switch, read now. A failed read and a missing row read the defaults:
 *  the important pushes keep going and the rest stay quiet. */
export async function readPushSwitches(admin: SupabaseClient): Promise<PushSwitches> {
  const { data, error } = await admin
    .from("app_config")
    .select("notifications_config")
    .eq("id", 1)
    .maybeSingle();
  if (error) console.error("[notifications] policy read failed; every switch reads its default:", error.message);
  return pushSwitchesFrom(error ? null : data?.notifications_config);
}

/** Whether an event of this type sends a push, read now. THE one question a
 *  sender asks. A name with no switch of its own is `other`. */
export async function pushAllowed(admin: SupabaseClient, eventType: PushEventType): Promise<boolean> {
  const switches = await readPushSwitches(admin);
  return switches[isPushEventType(eventType) ? eventType : "other"];
}
