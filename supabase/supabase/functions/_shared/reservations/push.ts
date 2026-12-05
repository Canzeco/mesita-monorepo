// A reservation push. Every outcome that writes a Me › Notifications row is
// pushed to the guest's devices, whatever consumer_notify says: an `app` guest
// has no other channel and a `call` guest can miss the ring (MESITA-5566).
// The payload is the place name and the reservation state. It never includes
// an amount, a token, or a link. A failed send does not throw into the
// reservation that already committed.
//
// Once per outcome (MESITA-5621). A push is the phone's copy of a
// Me › Notifications row, and one guest gets one outcome once:
//   · a try is taken by one atomic write (SQL consumer_push_send_claim), so of
//     two callers arriving together one sends and the other sends nothing;
//   · an outcome is tried three times at most, and a guest with no device
//     uses up no try;
//   · when a device registers (consumer-push-register), the guest's recent
//     notification rows are offered again through the same claim, so an
//     outcome that happened before the device existed still arrives;
//   · an outcome that reached one device is not sent again when a second
//     device registers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const TRIES = 3;

export type PushMessage = {
  title: string;
  body: string;
  data: { place_name?: string; state: string };
};

// What the place did, in the guest's words: the sentences Me › Notifications
// shows (web-consumer components/consumer/notification-row.tsx), so the locked
// screen and the list say the same thing. English, the app's one active
// language; when the guest's language is stored, both read it from a catalog.
function outcomeSentence(outcome: string): string {
  switch (outcome) {
    case "confirmed":
      return "confirmed your table.";
    case "declined":
      return "couldn't take your table.";
    case "counter_offer":
      return "offered another time.";
    case "change_proposed":
      return "asked to change your table.";
    case "unreachable":
      return "didn't answer when Mesita called.";
    case "unresolved":
      return "didn't confirm your table yet.";
    case "place_cancelled":
      return "cancelled your table.";
    default:
      return "updated your reservation.";
  }
}

/** The locked-screen text: the place's name over what it did. The state word
 *  travels in `data` only, for the app to read. */
export function reservationPushMessage(placeName: string | null, outcome: string): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: PushMessage["data"] = { state: outcome.slice(0, 40) };
  if (name && name !== "(unnamed)") data.place_name = name;
  const sentence = outcomeSentence(outcome);
  return data.place_name
    ? { title: data.place_name, body: sentence[0].toUpperCase() + sentence.slice(1), data }
    : { title: "Mesita", body: `The place ${sentence}`, data };
}

export type Post = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean }>;

/** Three tries of the same body. The response is not logged. */
export async function deliverPush(tokens: string[], message: PushMessage, post: Post): Promise<boolean> {
  const live = tokens.filter((token) => token.length > 0);
  if (live.length === 0) return false;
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
      if (res.ok) return true;
    } catch {
      // The next try uses the same body. The error is not logged: it can echo a token.
    }
  }
  return false;
}

type TokenRow = { token?: string | null };
type NoticeRow = { payload?: unknown };

/** What a send needs to know. A ReservationNotice is one; so is a stored
 *  Me › Notifications row (offerUnsentReservationPushes). */
export type PushNotice = {
  consumerId: string;
  reservationId: string;
  outcome: string;
  placeName: string | null;
};

/** Expo gets ten seconds per request, so three tries end well inside the two
 *  minutes a claim is held (consumer_push_send_claim). */
const expoPost: Post = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });

/** The guest's device tokens; null when they could not be read. */
async function guestTokens(admin: SupabaseClient, consumerId: string): Promise<string[] | null> {
  const tokens = await admin
    .from("consumer_push_tokens")
    .select("token")
    .eq("consumer_id", consumerId);
  if (tokens.error) return null;
  return ((tokens.data ?? []) as TokenRow[]).map((item) => item.token ?? "").filter((token) => token.length > 0);
}

/** Take a try, send, and write down how it went. True when Expo took it.
 *  The claim is the only gate: it answers false when the outcome was sent, is
 *  being sent by another caller right now, or has used its three tries. */
async function sendClaimed(
  admin: SupabaseClient,
  n: PushNotice,
  tokens: string[],
  post: Post,
): Promise<boolean> {
  const claim = await admin.rpc("consumer_push_send_claim", {
    p_reservation_id: n.reservationId,
    p_outcome: n.outcome,
  });
  if (claim.error || claim.data !== true) return false;

  const sent = await deliverPush(tokens, reservationPushMessage(n.placeName, n.outcome), post);
  // Sent: closed for good. Refused: the claim is given back, so the next offer
  // (a device registering) can take the next try without waiting it out.
  const written = await admin.from("consumer_push_sends")
    .update(sent ? { sent_at: new Date().toISOString() } : { claimed_at: null })
    .eq("reservation_id", n.reservationId)
    .eq("outcome", n.outcome);
  // A sent push whose sent_at was not written can go out once more when a
  // device registers after the claim is void: say so in the logs.
  if (written?.error) {
    console.error("reservation push: the send was not written down", {
      reservationId: n.reservationId,
      outcome: n.outcome,
      sent,
      error: written.error.message,
    });
  }
  return sent;
}

/** Send after the notification row exists. A miss or a dead provider leaves
 *  the reservation as it is. A guest with no device registered uses up no
 *  try: the claim is taken only when there is a token to offer to Expo. */
export async function sendReservationPush(
  admin: SupabaseClient,
  n: PushNotice,
  post: Post = expoPost,
): Promise<void> {
  try {
    const tokens = await guestTokens(admin, n.consumerId);
    if (!tokens || tokens.length === 0) return;
    await sendClaimed(admin, n, tokens, post);
  } catch {
    console.error(`[push] ${n.reservationId} not sent`);
  }
}

/** How far back a newly registered device is caught up. An outcome older than
 *  this is news the guest has already met in the app or on the call. */
export const OFFER_WINDOW_HOURS = 24;
/** At most this many reservations are caught up at once, the newest ones. */
export const OFFER_MAX = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** A device just registered: offer the guest the reservation outcomes they
 *  have not been pushed. The source is Me › Notifications itself, the rows of
 *  the last OFFER_WINDOW_HOURS, and only the newest row of each reservation:
 *  a table that was offered another time and then confirmed is pushed as
 *  confirmed, not as both. Each goes through the same claim as the outcome's
 *  own send, so what was already sent, is being sent, or is out of tries is
 *  skipped. Answers how many pushes went out. Never throws. */
export async function offerUnsentReservationPushes(
  admin: SupabaseClient,
  consumerId: string,
  post: Post = expoPost,
  now: Date = new Date(),
): Promise<number> {
  try {
    const tokens = await guestTokens(admin, consumerId);
    if (!tokens || tokens.length === 0) return 0;

    const since = new Date(now.getTime() - OFFER_WINDOW_HOURS * 3_600_000).toISOString();
    const rows = await admin
      .from("consumer_notifications")
      .select("payload, created_at")
      .eq("consumer_id", consumerId)
      .eq("kind", "reservation")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(50);
    if (rows.error) return 0;

    // Newest first, so the first row seen for a reservation is its latest outcome.
    const latest = new Map<string, PushNotice>();
    for (const row of (rows.data ?? []) as NoticeRow[]) {
      const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
      const reservationId = text(payload.reservation_id);
      const outcome = text(payload.outcome);
      if (!UUID.test(reservationId) || !outcome || outcome.length > 40 || latest.has(reservationId)) continue;
      latest.set(reservationId, { consumerId, reservationId, outcome, placeName: text(payload.place_name) || null });
    }

    let sent = 0;
    // Oldest of the kept ones first, so the phone stacks them in the order they happened.
    for (const notice of [...latest.values()].slice(0, OFFER_MAX).reverse()) {
      if (await sendClaimed(admin, notice, tokens, post)) sent += 1;
    }
    return sent;
  } catch {
    console.error("[push] catch-up for a new device failed");
    return 0;
  }
}
