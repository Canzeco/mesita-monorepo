// A reservation push. Every outcome that writes a Me › Notifications row is
// pushed to the guest's devices, whatever consumer_notify says: an `app` guest
// has no other channel and a `call` guest can miss the ring (MESITA-5566).
// The payload is the place name and the reservation state. It never includes
// an amount, a token, or a link. A failed send does not throw into the
// reservation that already committed.
//
// Once per notification row (MESITA-5621, MESITA-5638). A push is the phone's
// copy of one Me › Notifications row, and the guest gets each row once:
//   · the send is keyed by the row's id, so a second counter-offer on one
//     reservation is its own push and the first is not pushed again;
//   · a try is taken by one atomic write (SQL consumer_push_send_claim), so of
//     two callers arriving together one sends and the other sends nothing;
//   · a row is tried three times at most, and a guest with no device uses up
//     no try;
//   · a try counts as sent only when Expo took the push for at least one
//     device: Expo answers 200 with one ticket per token, and a ticket can be
//     an error. A token Expo says no device holds (`DeviceNotRegistered`) is
//     dropped;
//   · when a device registers (consumer-push-register), the guest's recent
//     notification rows are offered again through the same claim, so an
//     outcome that happened before the device existed still arrives, unless
//     the table no longer stands (the guest cancelled it or its time passed)
//     or the row is an offer the guest has already answered (MESITA-5853);
//   · a row that reached one device is not sent again when a second device
//     registers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { deleteDeadPushTokens } from "../consumers/push-tokens.ts";
import { changeIsOpen } from "./reservation-change.ts";
import { readTicket } from "./reservation-doc.ts";
import { offerOpen } from "./reservation-negotiation.ts";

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

type TokenRow = { token?: string | null };
type NoticeRow = { id?: unknown; payload?: unknown };
type ReservationRow = {
  consumer_id?: unknown;
  state?: unknown;
  reserved_at?: unknown;
  cancelled_by?: unknown;
  reported_verdict?: unknown;
  attempts_state?: unknown;
  change_state?: unknown;
  change_expires_at?: unknown;
};

/** What a send needs to know: one Me › Notifications row about a reservation,
 *  just written (notifyReservationOutcome) or stored
 *  (offerUnsentReservationPushes). */
export type PushNotice = {
  /** consumer_notifications.id: the key of the send. */
  notificationId: string;
  consumerId: string;
  reservationId: string;
  outcome: string;
  placeName: string | null;
};

/** Expo gets ten seconds per request, so three tries end well inside the two
 *  minutes a claim is held (consumer_push_send_claim). */
const expoPost: Post = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  return { ok: res.ok, json: () => res.json() };
};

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
 *  row was sent, is being sent by another caller right now, or has used its
 *  three tries. */
async function sendClaimed(
  admin: SupabaseClient,
  n: PushNotice,
  tokens: string[],
  post: Post,
): Promise<boolean> {
  const claim = await admin.rpc("consumer_push_send_claim", {
    p_notification_id: n.notificationId,
    p_reservation_id: n.reservationId,
    p_outcome: n.outcome,
  });
  if (claim.error || claim.data !== true) return false;

  const { sent, dead } = await deliverPush(tokens, reservationPushMessage(n.placeName, n.outcome), post);
  // Sent: closed for good. Refused, by the request or by every ticket: the
  // claim is given back, so the next offer (a device registering) can take
  // the next try without waiting it out.
  const written = await admin.from("consumer_push_sends")
    .update(sent ? { sent_at: new Date().toISOString() } : { claimed_at: null })
    .eq("notification_id", n.notificationId);
  // A token no device holds is dropped, so the next send does not offer it
  // and a guest left with none uses up no more tries.
  if (dead.length > 0) {
    const dropped = await deleteDeadPushTokens(admin, n.consumerId, dead);
    if (dropped?.error) console.error("reservation push: a dead token was not dropped", { error: dropped.error.message });
  }
  // A sent push whose sent_at was not written can go out once more when a
  // device registers after the claim is void: say so in the logs.
  if (written?.error) {
    console.error("reservation push: the send was not written down", {
      notificationId: n.notificationId,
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

/** What the catch-up reads of a reservation to know whether its table stands
 *  and whether an offer on it still waits for the guest. */
const RESERVATION_NOW =
  "consumer_id, state, reserved_at, cancelled_by, reported_verdict, attempts_state, change_state, change_expires_at";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Whether the table a stored notification is about still stands at `now`.
 *  Not when its time has passed. Not when the reservation is cancelled,
 *  except for the news that the place cancelled it, which is true exactly
 *  then (a guest's own cancel writes no notification row). A reservation that
 *  was not read, or is not this guest's, does not stand: no push is better
 *  than a false one. */
function tableStands(reservation: ReservationRow | null, n: PushNotice, now: Date): boolean {
  if (!reservation || reservation.consumer_id !== n.consumerId) return false;
  const outcome = n.outcome;
  const at = typeof reservation.reserved_at === "string" ? Date.parse(reservation.reserved_at) : NaN;
  if (!Number.isFinite(at) || at <= now.getTime()) return false;
  if (reservation.state !== "cancelled") return true;
  return outcome === "place_cancelled" && reservation.cancelled_by !== "consumer";
}

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Whether a stored notification is still news at `now`. Every outcome but
 *  two is: it says what happened. A `counter_offer` and a `change_proposed`
 *  ask the guest for an answer, so they are news only while the reservation
 *  still waits for it (MESITA-5853): the counter-offer is open (offerOpen)
 *  or the proposed change can still be answered (changeIsOpen). The answer is
 *  read from the reservation itself: accepting or refusing an offer in the
 *  app writes no notification row, so the offer's row stays the newest one. */
function stillWaits(reservation: ReservationRow, outcome: string, now: Date): boolean {
  const state = str(reservation.state) ?? "";
  const reserved_at = str(reservation.reserved_at) ?? "";
  if (outcome === "counter_offer") {
    return offerOpen({
      state,
      reserved_at,
      attempts_state: str(reservation.attempts_state),
      reported_verdict: str(reservation.reported_verdict),
      alternatives: null,
    });
  }
  if (outcome === "change_proposed") {
    return changeIsOpen({
      state,
      reserved_at,
      change_state: str(reservation.change_state),
      change_expires_at: str(reservation.change_expires_at),
      change_reserved_at: null,
      change_party_size: null,
    }, now);
  }
  return true;
}

/** A device just registered: offer the guest the reservation outcomes they
 *  have not been pushed. The source is Me › Notifications itself, the rows of
 *  the last OFFER_WINDOW_HOURS, and only the newest row of each reservation:
 *  a table that was offered another time and then confirmed is pushed as
 *  confirmed, not as both. The reservation is read too: a table that no
 *  longer stands is skipped (tableStands, MESITA-5638), and so is an offer
 *  the guest has already answered (stillWaits, MESITA-5853). Each goes through the
 *  same claim as the outcome's own send, so what was already sent, is being
 *  sent, or is out of tries is skipped. Answers how many pushes went out.
 *  Never throws. */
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
      .select("id, payload, created_at")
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
      const notificationId = text(row.id);
      const reservationId = text(payload.reservation_id);
      const outcome = text(payload.outcome);
      if (!UUID.test(notificationId) || !UUID.test(reservationId) || !outcome || outcome.length > 40) continue;
      if (latest.has(reservationId)) continue;
      latest.set(reservationId, {
        notificationId,
        consumerId,
        reservationId,
        outcome,
        placeName: text(payload.place_name) || null,
      });
    }

    // The reservation as it is now, through its door (readTicket): the
    // notification row says what happened, not whether the table still
    // stands or its offer still waits. Newest first, until OFFER_MAX rows
    // that are still news are found.
    const standing: PushNotice[] = [];
    for (const notice of latest.values()) {
      if (standing.length >= OFFER_MAX) break;
      const { row } = await readTicket<ReservationRow>(admin, notice.reservationId, RESERVATION_NOW);
      if (row && tableStands(row, notice, now) && stillWaits(row, notice.outcome, now)) standing.push(notice);
    }

    let sent = 0;
    // Oldest of the kept ones first, so the phone stacks them in the order they happened.
    for (const notice of standing.reverse()) {
      // A token dropped by an earlier send in this loop is still in `tokens`;
      // Expo answers the same for it and the delete is a no-op.
      if (await sendClaimed(admin, notice, tokens, post)) sent += 1;
    }
    return sent;
  } catch {
    console.error("[push] catch-up for a new device failed");
    return 0;
  }
}
