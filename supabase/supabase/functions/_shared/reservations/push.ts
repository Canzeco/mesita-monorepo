// A reservation's push: its words, its switch, and which of its stored rows
// are still news. The sending itself (the switch, the claim, the three
// tries, Expo, the catch-up loop) is the one sender,
// _shared/notifications/push.ts (MESITA-5723).
//
// Every outcome that writes a Me › Notifications row asks for a push, whatever
// consumer_notify says: an `app` guest has no other channel and a `call` guest
// can miss the ring (MESITA-5566). Whether it goes out is the switch of its
// event type (reservationEventType): reservation_made, reservation_finished or
// reservation_needs_answer. The payload is the place name and the reservation
// state. It never includes an amount, a token, or a link. The sentences, in
// the guest's language, are ../notifications/push-text.ts (MESITA-5826).
//
// The catch-up (a device registering) offers the newest row of each
// reservation of the last day, unless the table no longer stands (the guest
// cancelled it or its time passed, MESITA-5638) or the row is an offer the
// guest has already answered (MESITA-5853).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  type CatchUpSource,
  expoPost,
  OFFER_MAX,
  OFFER_WINDOW_HOURS,
  offerUnsentPushes,
  type Post,
  type PushEvent,
  type PushMessage,
  sendPush,
} from "../notifications/push.ts";
import type { PushEventType } from "../notifications/policy.ts";
import { type PushLocale, pushText, type PushTextKey } from "../notifications/push-text.ts";
import { changeIsOpen } from "./reservation-change.ts";
import { readTicket } from "./reservation-doc.ts";
import { offerOpen } from "./reservation-negotiation.ts";

export { OFFER_MAX, OFFER_WINDOW_HOURS };

/** The outcomes that have a sentence of their own in ../notifications/push-text.ts;
 *  any other reads "updated your reservation". */
const OUTCOME_KEYS = {
  made: "reservation.made",
  confirmed: "reservation.confirmed",
  declined: "reservation.declined",
  counter_offer: "reservation.counter_offer",
  change_proposed: "reservation.change_proposed",
  unreachable: "reservation.unreachable",
  unresolved: "reservation.unresolved",
  place_cancelled: "reservation.place_cancelled",
} as const satisfies Record<string, PushTextKey>;

/** What the place did, in the guest's words: the sentences Me › Notifications
 *  shows (each app's notification row), so the locked screen and the list say
 *  the same thing, in the guest's language (MESITA-5826). */
function outcomeKey(outcome: string): (typeof OUTCOME_KEYS)[keyof typeof OUTCOME_KEYS] | "reservation.other" {
  return Object.hasOwn(OUTCOME_KEYS, outcome) ? OUTCOME_KEYS[outcome as keyof typeof OUTCOME_KEYS] : "reservation.other";
}

/** The locked-screen text: the place's name over what it did, in `locale`.
 *  The name is never translated. The state word travels in `data` only, for
 *  the app to read. */
export function reservationPushMessage(placeName: string | null, outcome: string, locale: PushLocale = "en"): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { state: outcome.slice(0, 40) };
  if (name && name !== "(unnamed)") data.place_name = name;
  const key = outcomeKey(outcome);
  return data.place_name
    ? { title: data.place_name, body: pushText(locale, key), data }
    : { title: "Mesita", body: pushText(locale, `${key}.unnamed`), data };
}

/** Which switch an outcome's push answers to (policy.ts): the guest made it;
 *  it is over (confirmed, declined, expired, cancelled by the place); or the
 *  place waits for the guest's answer. `unreachable` and `unresolved` are the
 *  two ways a booking expires (reservation-dead-end.ts). Anything else is
 *  `other`. */
export function reservationEventType(outcome: string): PushEventType {
  switch (outcome) {
    case "made":
      return "reservation_made";
    case "confirmed":
    case "declined":
    case "unreachable":
    case "unresolved":
    case "place_cancelled":
      return "reservation_finished";
    case "counter_offer":
    case "change_proposed":
      return "reservation_needs_answer";
    default:
      return "other";
  }
}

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
 *  just written (notifyReservationOutcome) or stored (the catch-up). */
export type PushNotice = {
  /** consumer_notifications.id: the key of the send. */
  notificationId: string;
  consumerId: string;
  reservationId: string;
  outcome: string;
  placeName: string | null;
};

/** The one sender's event for a reservation row. */
export function reservationPushEvent(n: PushNotice): PushEvent {
  return {
    notificationId: n.notificationId,
    consumerId: n.consumerId,
    eventType: reservationEventType(n.outcome),
    subjectId: n.reservationId,
    message: (locale) => reservationPushMessage(n.placeName, n.outcome, locale),
  };
}

/** Send after the notification row exists, through the one sender: its
 *  switch, its claim, its three tries. Never throws. */
export async function sendReservationPush(
  admin: SupabaseClient,
  n: PushNotice,
  post: Post = expoPost,
): Promise<void> {
  await sendPush(admin, reservationPushEvent(n), post);
}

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

/** The reservation part of the catch-up. Of the rows of the window, only the
 *  newest of each reservation: a table that was offered another time and then
 *  confirmed is pushed as confirmed, not as both, and not at all when the
 *  confirmed switch is off. The reservation is read too: a table that no
 *  longer stands is skipped (tableStands, MESITA-5638), and so is an offer the
 *  guest has already answered (stillWaits, MESITA-5853). Newest first, until
 *  `max` rows that are still news are found. */
export const reservationCatchUp: CatchUpSource = {
  kind: "reservation",
  async pick(admin, consumerId, rows, now, allowed, max) {
    // Newest first, so the first row seen for a reservation is its latest outcome.
    const latest = new Map<string, PushNotice>();
    for (const row of rows) {
      const notificationId = text(row.id);
      const reservationId = text(row.payload.reservation_id);
      const outcome = text(row.payload.outcome);
      if (!UUID.test(notificationId) || !UUID.test(reservationId) || !outcome || outcome.length > 40) continue;
      if (latest.has(reservationId)) continue;
      latest.set(reservationId, {
        notificationId,
        consumerId,
        reservationId,
        outcome,
        placeName: text(row.payload.place_name) || null,
      });
    }

    // The reservation as it is now, through its door (readTicket): the
    // notification row says what happened, not whether the table still
    // stands or its offer still waits.
    const owed: PushEvent[] = [];
    for (const notice of latest.values()) {
      if (owed.length >= max) break;
      if (!allowed(reservationEventType(notice.outcome))) continue;
      const { row } = await readTicket<ReservationRow>(admin, notice.reservationId, RESERVATION_NOW);
      if (row && tableStands(row, notice, now) && stillWaits(row, notice.outcome, now)) {
        owed.push(reservationPushEvent(notice));
      }
    }
    return owed;
  },
};

/** A device just registered: the reservation rows the guest has not been
 *  pushed, through the one sender's catch-up. Answers how many pushes went
 *  out. Never throws. */
export async function offerUnsentReservationPushes(
  admin: SupabaseClient,
  consumerId: string,
  post: Post = expoPost,
  now: Date = new Date(),
): Promise<number> {
  return await offerUnsentPushes(admin, consumerId, [reservationCatchUp], post, now);
}
