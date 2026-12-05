// The one push sender (MESITA-5723). Every push a guest's phone gets goes
// through here: one Me › Notifications row, one event type, one subject. The
// caller writes the row first, then hands it here; the text of each kind of
// event stays with its domain (reservations: _shared/reservations/push.ts).
//
//   · the switch: before anything else the sender asks pushAllowed(eventType)
//     (./policy.ts). A switch that is off sends nothing and takes no try; the
//     row in Me › Notifications is there either way;
//   · once per notification row (MESITA-5621, MESITA-5638): a try is taken by
//     one atomic write (SQL consumer_push_event_claim), so of two callers
//     arriving together one sends and the other sends nothing;
//   · a row is tried three times at most, and a guest with no device uses up
//     no try;
//   · a try counts as sent only when Expo took the push for at least one
//     device: Expo answers 200 with one ticket per token, and a ticket can be
//     an error. A token Expo says no device holds (`DeviceNotRegistered`) is
//     dropped;
//   · the catch-up: when a device registers (consumer-push-register), each
//     domain's recent rows that are still news are offered again through the
//     same switch and the same claim (offerUnsentPushes), so an event that
//     happened before the device existed still arrives once;
//   · a row that reached one device is not sent again when a second device
//     registers.
//
// The payload is what the domain's message says. It never includes an
// amount, a token or a link. A failed send never throws into the work that
// already committed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { deleteDeadPushTokens } from "../consumers/push-tokens.ts";
import { type PushEventType, readPushSwitches, pushAllowed, type PushSwitches } from "./policy.ts";

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const TRIES = 3;

export type PushMessage = {
  title: string;
  body: string;
  /** For the app to read; never shown. Short words only. */
  data: Record<string, string>;
};

export type Post = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** How a send went: `sent` when Expo took the push for at least one device;
 *  `dead` holds the tokens Expo says no device holds any more. */
export type Delivery = { sent: boolean; dead: string[] };

/** Expo's answer to a 200: `{ data: [ticket, …] }`, one ticket per message in
 *  the order sent. A ticket is `{ status: "ok" }` or `{ status: "error",
 *  details: { error: "DeviceNotRegistered" | … } }`. Null when the body is not
 *  that: an answer with no tickets is no answer. */
function readTickets(body: unknown, tokens: string[]): Delivery | null {
  const data = body && typeof body === "object" ? (body as { data?: unknown }).data : null;
  if (!Array.isArray(data) || data.length === 0) return null;
  const delivery: Delivery = { sent: false, dead: [] };
  data.forEach((ticket, index) => {
    const t = (ticket && typeof ticket === "object" ? ticket : {}) as { status?: unknown; details?: unknown };
    if (t.status === "ok") delivery.sent = true;
    const details = (t.details && typeof t.details === "object" ? t.details : {}) as { error?: unknown };
    if (t.status === "error" && details.error === "DeviceNotRegistered" && tokens[index]) {
      delivery.dead.push(tokens[index]);
    }
  });
  return delivery;
}

/** Three tries of the same body, until Expo answers with its tickets. The
 *  tickets are the answer: when none is `ok` nothing was sent, and the same
 *  body is not offered again in this send. The response is not logged. */
export async function deliverPush(tokens: string[], message: PushMessage, post: Post): Promise<Delivery> {
  const live = tokens.filter((token) => token.length > 0);
  if (live.length === 0) return { sent: false, dead: [] };
  const body = JSON.stringify(live.map((to) => ({
    to,
    title: message.title,
    body: message.body,
    data: message.data,
  })));
  for (let attempt = 0; attempt < TRIES; attempt++) {
    try {
      const res = await post(EXPO_PUSH, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
      });
      if (res.ok) {
        const delivery = readTickets(await res.json(), live);
        if (delivery) return delivery;
      }
    } catch {
      // The next try uses the same body. The error is not logged: it can echo a token.
    }
  }
  return { sent: false, dead: [] };
}

/** Expo gets ten seconds per request, so three tries end well inside the two
 *  minutes a claim is held (consumer_push_event_claim). */
export const expoPost: Post = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  return { ok: res.ok, json: () => res.json() };
};

/** One push: the phone's copy of one Me › Notifications row. */
export type PushEvent = {
  /** consumer_notifications.id: the key of the send. */
  notificationId: string;
  consumerId: string;
  /** Its switch (policy.ts). */
  eventType: PushEventType;
  /** What the event is about: a reservation's id, a purchase's id. */
  subjectId: string;
  message: PushMessage;
};

type TokenRow = { token?: string | null };

/** The guest's device tokens; null when they could not be read. */
async function guestTokens(admin: SupabaseClient, consumerId: string): Promise<string[] | null> {
  const tokens = await admin
    .from("consumer_push_tokens")
    .select("token")
    .eq("consumer_id", consumerId);
  if (tokens.error) return null;
  return ((tokens.data ?? []) as TokenRow[]).map((item) => item.token ?? "").filter((token) => token.length > 0);
}

/** Take a try, send, and write down how it went. True when Expo took it for
 *  at least one device. The claim is the only gate: it answers false when the
 *  row was sent, is being sent by another caller right now, has used its
 *  three tries, or does not exist. */
async function sendClaimed(
  admin: SupabaseClient,
  event: PushEvent,
  tokens: string[],
  post: Post,
): Promise<boolean> {
  const claim = await admin.rpc("consumer_push_event_claim", {
    p_notification_id: event.notificationId,
    p_event_type: event.eventType,
    p_subject_id: event.subjectId,
  });
  if (claim.error || claim.data !== true) return false;

  const { sent, dead } = await deliverPush(tokens, event.message, post);
  // Sent: closed for good. Refused, by the request or by every ticket: the
  // claim is given back, so the next offer (a device registering) can take
  // the next try without waiting it out.
  const written = await admin.from("consumer_push_sends")
    .update(sent ? { sent_at: new Date().toISOString() } : { claimed_at: null })
    .eq("notification_id", event.notificationId);
  // A token no device holds is dropped, so the next send does not offer it
  // and a guest left with none uses up no more tries.
  if (dead.length > 0) {
    const dropped = await deleteDeadPushTokens(admin, event.consumerId, dead);
    if (dropped?.error) console.error("push: a dead token was not dropped", { error: dropped.error.message });
  }
  // A sent push whose sent_at was not written can go out once more when a
  // device registers after the claim is void: say so in the logs.
  if (written?.error) {
    console.error("push: the send was not written down", {
      notificationId: event.notificationId,
      eventType: event.eventType,
      subjectId: event.subjectId,
      sent,
      error: written.error.message,
    });
  }
  return sent;
}

/** Send after the notification row exists. A switch that is off, a guest with
 *  no device, a miss or a dead provider leave everything as it is: the claim
 *  is taken only when the switch is on and there is a token to offer to
 *  Expo, so neither uses up a try. Never throws. */
export async function sendPush(admin: SupabaseClient, event: PushEvent, post: Post = expoPost): Promise<void> {
  try {
    if (!(await pushAllowed(admin, event.eventType))) return;
    const tokens = await guestTokens(admin, event.consumerId);
    if (!tokens || tokens.length === 0) return;
    await sendClaimed(admin, event, tokens, post);
  } catch {
    console.error(`[push] ${event.eventType} ${event.subjectId} not sent`);
  }
}

// ── The catch-up for a device that just registered ───────────────────────────

/** How far back a newly registered device is caught up. An event older than
 *  this is news the guest has already met in the app. */
export const OFFER_WINDOW_HOURS = 24;
/** At most this many pushes per source are caught up at once, the newest. */
export const OFFER_MAX = 5;

/** A Me › Notifications row as the catch-up reads it. */
export type StoredNotification = { id: string; payload: Record<string, unknown>; createdAt: string };

/** One domain's part of the catch-up: the kind of row it writes, and which of
 *  its recent rows are still news. */
export type CatchUpSource = {
  /** consumer_notifications.kind. */
  kind: string;
  /** From the guest's rows of this kind in the window, newest first: the
   *  pushes still owed, newest first, at most `max`. `allowed` is each event
   *  type's switch: a row whose switch is off is not news for the phone and
   *  must not take the place of one that is. Never throws. */
  pick(
    admin: SupabaseClient,
    consumerId: string,
    rows: StoredNotification[],
    now: Date,
    allowed: (eventType: PushEventType) => boolean,
    max: number,
  ): Promise<PushEvent[]>;
};

/** A device just registered: offer the guest the events they have not been
 *  pushed. The source is Me › Notifications itself, the rows of the last
 *  OFFER_WINDOW_HOURS; each source says which of its rows are still news.
 *  Each goes through the same claim as the event's own send, so what was
 *  already sent, is being sent, or is out of tries is skipped. Oldest first,
 *  so the phone stacks them in the order they happened. Answers how many
 *  pushes went out. Never throws. */
export async function offerUnsentPushes(
  admin: SupabaseClient,
  consumerId: string,
  sources: CatchUpSource[],
  post: Post = expoPost,
  now: Date = new Date(),
): Promise<number> {
  try {
    const tokens = await guestTokens(admin, consumerId);
    if (!tokens || tokens.length === 0) return 0;
    // Read once for the whole catch-up.
    const switches: PushSwitches = await readPushSwitches(admin);
    const allowed = (eventType: PushEventType) => switches[eventType] === true;

    const since = new Date(now.getTime() - OFFER_WINDOW_HOURS * 3_600_000).toISOString();
    const owed: { event: PushEvent; at: string }[] = [];
    for (const source of sources) {
      const rows = await admin
        .from("consumer_notifications")
        .select("id, payload, created_at")
        .eq("consumer_id", consumerId)
        .eq("kind", source.kind)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(50);
      if (rows.error) continue;
      const stored: StoredNotification[] = [];
      const at = new Map<string, string>();
      for (const row of (rows.data ?? []) as { id?: unknown; payload?: unknown; created_at?: unknown }[]) {
        const id = typeof row.id === "string" ? row.id : "";
        const createdAt = typeof row.created_at === "string" ? row.created_at : "";
        const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
        stored.push({ id, payload, createdAt });
        if (id) at.set(id, createdAt);
      }
      const events = await source.pick(admin, consumerId, stored, now, allowed, OFFER_MAX);
      for (const event of events.slice(0, OFFER_MAX)) {
        if (!allowed(event.eventType)) continue;
        owed.push({ event, at: at.get(event.notificationId) ?? "" });
      }
    }

    owed.sort((a, b) => a.at.localeCompare(b.at));
    let sent = 0;
    for (const { event } of owed) {
      // A token dropped by an earlier send in this loop is still in `tokens`;
      // Expo answers the same for it and the delete is a no-op.
      if (await sendClaimed(admin, event, tokens, post)) sent += 1;
    }
    return sent;
  } catch {
    console.error("[push] catch-up for a new device failed");
    return 0;
  }
}
