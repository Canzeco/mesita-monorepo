// Me › Notifications — the row a reservation outcome writes, through the one
// writer (../notifications/consumer-notification.ts).
//
// A reservation reaches the guest through this row only (Mesita calls no
// guest, MESITA-7295), which the guest app renders (mobile
// features/notifications) as one line per outcome under the place's name and
// photo. Every outcome the guest has to know about or act on writes one row
// and asks for one push (./push.ts, through the one sender
// _shared/notifications/push.ts). The row is written whatever the push
// switches say (MESITA-5723); the switch of the outcome's event type decides
// only whether the phone hears of it.
//
//   outcome          written when
//   ───────────────  ─────────────────────────────────────────────────────────
//   made             the guest booked: the ticket exists and Mesita is about
//                    to call the place (consumer-reservation-create,
//                    reservation-book.ts, MESITA-5723)
//   confirmed        the place confirmed (internal-reservation-call-place)
//   counter_offer    the place offered alternatives — the guest picks one
//   declined         the place said no
//   unreachable      nobody who books was reached after every attempt
//   unresolved       the call ended without a verdict, or the line was wrong
//   place_cancelled  the place called Mesita to cancel (a3, place-lane.ts)
//   change_proposed  the place asked to change the time or party size; the
//                    guest accepts or declines in the app (MESITA-4073)
//
// Best-effort: the row is a courtesy copy of state reservations
// already holds, so a failed insert is logged and swallowed — it never fails
// the run that recorded the outcome. A row that was not written is not pushed
// either: the push only ever repeats a row the list holds (MESITA-5621).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import {
  insertConsumerNotification,
  type RESERVATION_NOTIFICATION_KINDS,
} from "../notifications/consumer-notification.ts";
import { sendReservationPush } from "./push.ts";

export type ReservationOutcome =
  | "made"
  | "confirmed"
  | "counter_offer"
  | "declined"
  | "unreachable"
  | "unresolved"
  | "place_cancelled"
  | "change_proposed";

export type ReservationNotice = {
  consumerId: string;
  reservationId: string;
  referenceCode: string | null;
  outcome: ReservationOutcome;
  /** places.name — the display name. */
  placeName: string | null;
  /** places.photos; the first one is the row's thumbnail. */
  placePhotos: unknown;
};

type ReservationNotificationRow = {
  consumer_id: string;
  kind: (typeof RESERVATION_NOTIFICATION_KINDS)[number];
  payload: Record<string, string>;
};

/**
 * The row for one outcome. The payload keys the guest app reads are
 * place_name and place_photo_url; each is left out rather than sent empty,
 * so the row falls back to the pin and "Mesita".
 */
export function reservationNotificationRow(
  n: ReservationNotice,
): ReservationNotificationRow {
  const payload: Record<string, string> = {
    reservation_id: n.reservationId,
    outcome: n.outcome,
  };
  if (n.referenceCode) payload.reference_code = n.referenceCode;
  const name = n.placeName?.trim();
  if (name && name !== "(unnamed)") payload.place_name = name;
  const photo = Array.isArray(n.placePhotos)
    ? n.placePhotos.find((p): p is string => typeof p === "string" && p.length > 0)
    : undefined;
  if (photo) payload.place_photo_url = photo;
  return { consumer_id: n.consumerId, kind: "reservation", payload };
}

export async function notifyReservationOutcome(
  admin: SupabaseClient,
  n: ReservationNotice,
): Promise<void> {
  try {
    // The row's id is chosen here, so the push that follows is keyed by the
    // row it copies (MESITA-5638) without reading it back.
    const id = crypto.randomUUID();
    const { error } = await insertConsumerNotification(admin, { id, ...reservationNotificationRow(n) });
    if (error) {
      // No row, no push (MESITA-5621): the push is the phone's copy of the
      // row, and the phone never shows an outcome Me › Notifications does not
      // hold. The reservation itself still says what happened (Bookings).
      console.error(
        `[reservation-notification] ${n.outcome} for ${n.reservationId} not written, so not pushed: ${error.message}`,
      );
      return;
    }
    await sendReservationPush(admin, { ...n, notificationId: id });
  } catch (err) {
    console.error(
      `[reservation-notification] ${n.outcome} for ${n.reservationId} threw: ${
        errorMessage(err)
      }`,
    );
  }
}
