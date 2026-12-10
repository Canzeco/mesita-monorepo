// The place team's phone notifications (MESITA-6552): which events a member
// of a place's team wants on the phone, one switch per event, each member's
// own (place_members.notify). Business › General › Notifications draws and
// flips them (business-place-get reads, business-notifications-set writes).
//
// THE one reader of place_members.notify. The stored blob is
// { "<event>": true | false }; a key it does not hold, or holds as anything
// that is not true or false, reads its default, so a member who never opened
// the card hears every event.
//
// A sender that pushes to a place's team (the bid pushes, MESITA-6545) asks
// teamPushAllowed for each member before reaching for the phone, and the
// guest-side policy (../notifications/policy.ts) as well. Nothing is cached:
// a saved switch decides the next push.
//
// Adding an event: one entry in TEAM_PUSH_EVENTS with its default.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Every team event with a switch, in the order the card lists them. */
export const TEAM_PUSH_EVENTS = {
  new_bid: { default: true },
  voucher_sold: { default: true },
  table_request: { default: true },
  payout: { default: true },
} as const satisfies Record<string, { default: boolean }>;

export type TeamPushEvent = keyof typeof TEAM_PUSH_EVENTS;

export const TEAM_PUSH_EVENT_NAMES = Object.keys(TEAM_PUSH_EVENTS) as TeamPushEvent[];

export type TeamPushSwitches = Record<TeamPushEvent, boolean>;

export function isTeamPushEvent(name: string): name is TeamPushEvent {
  return Object.hasOwn(TEAM_PUSH_EVENTS, name);
}

/** The stored blob as every event's switch: the stored boolean, else the
 *  default. Pure. */
export function teamSwitchesFrom(raw: unknown): TeamPushSwitches {
  const stored = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = {} as TeamPushSwitches;
  for (const name of TEAM_PUSH_EVENT_NAMES) {
    const value = Object.hasOwn(stored, name) ? stored[name] : undefined;
    out[name] = typeof value === "boolean" ? value : TEAM_PUSH_EVENTS[name].default;
  }
  return out;
}

/** A request's switches, kept to known events with boolean values; null when
 *  there is nothing valid to save. Pure. */
export function teamSwitchPatch(raw: unknown): Partial<TeamPushSwitches> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Partial<TeamPushSwitches> = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isTeamPushEvent(name) && typeof value === "boolean") out[name] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** This member's switches for this place, read now; null when the read
 *  failed or there is no seat. Never throws. Kept apart from the access
 *  gate's columns, so a failed read here never refuses a request. */
export async function readTeamSwitches(
  admin: SupabaseClient,
  placeId: string,
  consumerId: string,
): Promise<TeamPushSwitches | null> {
  try {
    const { data, error } = await admin
      .from("place_members")
      .select("notify")
      .eq("place_id", placeId)
      .eq("consumer_id", consumerId)
      .is("revoked_at", null)
      .maybeSingle();
    if (error) {
      console.error("[team-push] switch read failed:", error.message);
      return null;
    }
    return data ? teamSwitchesFrom((data as { notify?: unknown }).notify) : null;
  } catch {
    return null;
  }
}

/** Whether this member of this place wants a push for this event, read now.
 *  A failed read, or no live seat, answers the default: an important push
 *  keeps going. */
export async function teamPushAllowed(
  admin: SupabaseClient,
  placeId: string,
  consumerId: string,
  event: TeamPushEvent,
): Promise<boolean> {
  const switches = await readTeamSwitches(admin, placeId, consumerId);
  return switches ? switches[event] : TEAM_PUSH_EVENTS[event].default;
}
