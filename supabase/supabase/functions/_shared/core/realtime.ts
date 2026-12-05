// _shared/core/realtime.ts — the server side of Supabase Realtime
// (MESITA-5700; spec L1).
//
// One private Broadcast topic per signed-in guest, `user:<auth user id>`.
// Every screen of an app listens on that one channel, so a guest holds one
// Realtime connection with one channel on it. Only that guest can join the
// topic: the policy on realtime.messages (migration
// 20270125140300_realtime_guest_topic.sql) admits an authenticated user to
// `user:<their own id>` and to nothing else. Clients never send: there is no
// INSERT policy, and the only publisher is this file, with the service key.
//
// The event is a nudge, never data: { kind, id? } says "something of this
// kind changed", and the screen re-reads through its Edge Function. It never
// carries an amount, a name or a phone, and the shape is checked here so it
// cannot: `kind` is a short lowercase word, `id` is a row's uuid, and nothing
// else is sent.
//
// Behind the feature flag `realtime` (_shared/core/flags.ts): off, nothing is
// published. A publish that fails is logged and answers false; it never
// throws, so it never fails the write that caused it.
//
// The publish is one HTTP call to Realtime's broadcast endpoint
// (channel.httpSend): no socket is opened and nothing is written to the
// database.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "./flags.ts";

/** The Broadcast event name every guest topic carries. */
export const USER_EVENT = "change";

/** How long one publish may take before it is given up. */
const PUBLISH_TIMEOUT_MS = 2000;

/** What a guest's channel hears: what kind of thing changed, and which row. */
export type UserEvent = {
  /** A short lowercase word: "notification", "reservation", "credit". */
  kind: string;
  /** The changed row's uuid, when one row changed. */
  id?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = /^[a-z][a-z0-9_]{0,39}$/;

/** The one private topic of a signed-in guest. */
export function userTopic(userId: string): string {
  return `user:${userId.toLowerCase()}`;
}

/** The event as it is sent: kind and id only, or null when it is not one. */
export function userEventPayload(event: unknown): UserEvent | null {
  if (!event || typeof event !== "object" || Array.isArray(event)) return null;
  const { kind, id } = event as Record<string, unknown>;
  if (typeof kind !== "string" || !KIND.test(kind)) return null;
  if (id === undefined || id === null) return { kind };
  if (typeof id !== "string" || !UUID.test(id)) return null;
  return { kind, id: id.toLowerCase() };
}

/**
 * Tell one guest's screens that something changed. True when Realtime took
 * the event; false when the flag is off, the event is not one, or the publish
 * failed. Never throws.
 */
export async function publishToUser(
  admin: SupabaseClient,
  userId: string,
  event: UserEvent,
): Promise<boolean> {
  try {
    if (typeof userId !== "string" || !UUID.test(userId)) {
      console.error("[realtime] not published: the guest id is not a uuid");
      return false;
    }
    const payload = userEventPayload(event);
    if (!payload) {
      console.error("[realtime] not published: the event is not { kind, id? }");
      return false;
    }
    if (!(await flagOn(admin, "realtime"))) return false;

    const channel = admin.channel(userTopic(userId), { config: { private: true } });
    try {
      // The service key as the bearer: httpSend sends what the client holds,
      // and a client that never opened a socket holds none yet.
      await admin.realtime.setAuth();
      await channel.httpSend(USER_EVENT, payload, { timeout: PUBLISH_TIMEOUT_MS });
    } finally {
      // The client keeps every channel it made; one per guest would pile up.
      await admin.removeChannel(channel).catch(() => {});
    }
    return true;
  } catch (e) {
    console.error(`[realtime] publish failed (${event?.kind}):`, e instanceof Error ? e.message : e);
    return false;
  }
}
