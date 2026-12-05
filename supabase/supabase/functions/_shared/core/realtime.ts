// _shared/core/realtime.ts — the server side of Supabase Realtime
// (MESITA-5700; spec L1).
//
// Three kinds of private Broadcast topic, and one public:
//
//   user:<auth user id>   one per signed-in guest. Every screen of an app
//                         listens on that one channel, so a guest holds one
//                         Realtime connection with one channel on it. Only
//                         that guest can join it (migration
//                         20270126090400_realtime_guest_topic.sql).
//   place:<place id>      one per place (MESITA-5806). The Business Console
//                         opens it for the place whose pages are open, and
//                         Monitor re-reads its list on an event. Only a live
//                         member of the place in place_members, or Mesita
//                         staff, can join it (the place-topic migration).
//   bill:<channel_key>    one PUBLIC topic per bill (MESITA-5740), see
//                         billTopic below.
//   feed:all              one for everyone (MESITA-5798). Any signed-in guest
//                         may join it; the web app does while a Social feed
//                         is open, and counts "N new posts". The DATABASE
//                         publishes here, not this file: a trigger on
//                         place_activity announces { kind: "feed", id:
//                         <place id> } when a like the feed shows is written
//                         (migration 20270126091800_realtime_feed_topic.sql),
//                         under the same flag. One shared topic, not a
//                         publish per guest: a like is one message.
//
// Clients never send: there is no INSERT policy. The publishers are this
// file, with the service key, and the database itself: the feed's trigger,
// and for money, triggers on wallet_entries, wallet_purchases and the
// credit_ready notification send { kind: "balance", id: <place id> } and
// { kind: "purchase", id } to the guest's topic through realtime.send, in the
// writer's transaction, with the same shape and the same flag
// (internal.realtime_tell_guest, MESITA-5803, MESITA-5891). Every consumer_notifications
// row, whoever writes it (a TypeScript writer or a SQL one), sends
// { kind: "notification", id } the same way, from one trigger on that table
// (MESITA-5794): no writer here publishes it, so none can forget to.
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

/** The Broadcast event name every topic carries. */
export const USER_EVENT = "change";

/** The same name on a place's topic. */
export const PLACE_EVENT = USER_EVENT;

/** How long one publish may take before it is given up. */
const PUBLISH_TIMEOUT_MS = 2000;

/** What a guest's channel hears: what kind of thing changed, and which row. */
export type UserEvent = {
  /** A short lowercase word: "notification", "reservation", "balance",
   *  "purchase". */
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

/** The one private topic of a place. */
export function placeTopic(placeId: string): string {
  return `place:${placeId.toLowerCase()}`;
}

/** The one shared topic of the Social feeds (MESITA-5798). Published only by
 *  the database (place_activity_announce_feed), as { kind: FEED_KIND, id:
 *  <place id> }; the web app's live-channel.ts names the same string. */
export const FEED_TOPIC = "feed:all";

/** The kind every feed:all event carries. */
export const FEED_KIND = "feed";

/** One PUBLIC topic per bill (MESITA-5740): `bill:<pay_bills.channel_key>`,
 *  128 random bits in hex. Public because the waiter's page has no Supabase
 *  session; the key is unguessable and only the two live doors
 *  (consumer-pay-code-get, service-bill-get) answer it. Published only by
 *  the database (internal.pay_bills_announce, at commit, under the flag
 *  `bill_realtime`), as { version } and nothing else: the screens re-read
 *  through their door on every event. Null for anything that is not a key. */
export function billTopic(channelKey: unknown): string | null {
  return typeof channelKey === "string" && BILL_CHANNEL_KEY.test(channelKey) ? `bill:${channelKey}` : null;
}

const BILL_CHANNEL_KEY = /^[0-9a-f]{32}$/;

/** What a place's channel hears: the same nudge, { kind, id? }. Kinds in
 *  use (_shared/business/place-live.ts): "voucher" (a purchase credited or
 *  refunded), "bill" (a bill opened, answered, paid or ended; no id when a
 *  sweep ended several), "payment" (a card payment paid or refunded),
 *  "gift" (a credit link sent or claimed), "reservation" (created, or its
 *  status changed). */
export type PlaceEvent = UserEvent;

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
export function publishToUser(admin: SupabaseClient, userId: string, event: UserEvent): Promise<boolean> {
  return publish(admin, "guest", userId, userTopic, event);
}

/**
 * Tell the place's open console pages that a row of theirs changed
 * (MESITA-5806). The same promises as publishToUser: kind and id only, only
 * with the flag on, false on any failure, never a throw.
 */
export function publishToPlace(admin: SupabaseClient, placeId: string, event: PlaceEvent): Promise<boolean> {
  return publish(admin, "place", placeId, placeTopic, event);
}

/** One private broadcast to `topic(id)`: the shared body of both publishers. */
async function publish(
  admin: SupabaseClient,
  who: "guest" | "place",
  id: string,
  topic: (id: string) => string,
  event: UserEvent,
): Promise<boolean> {
  try {
    if (typeof id !== "string" || !UUID.test(id)) {
      console.error(`[realtime] not published: the ${who} id is not a uuid`);
      return false;
    }
    const payload = userEventPayload(event);
    if (!payload) {
      console.error("[realtime] not published: the event is not { kind, id? }");
      return false;
    }
    if (!(await flagOn(admin, "realtime"))) return false;

    const channel = admin.channel(topic(id), { config: { private: true } });
    try {
      // The service key as the bearer: httpSend sends what the client holds,
      // and a client that never opened a socket holds none yet.
      await admin.realtime.setAuth();
      await channel.httpSend(USER_EVENT, payload, { timeout: PUBLISH_TIMEOUT_MS });
    } finally {
      // The client keeps every channel it made; one per topic would pile up.
      await admin.removeChannel(channel).catch(() => {});
    }
    return true;
  } catch (e) {
    console.error(`[realtime] publish failed (${who}, ${event?.kind}):`, e instanceof Error ? e.message : e);
    return false;
  }
}
