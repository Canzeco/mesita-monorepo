// Me › Notifications — the writer of consumer_notifications.
//
// A reservation reaches the guest two ways: the a2 Confirmer call and this
// row, which the guest app renders (mobile features/notifications)
// as one line per outcome under the place's name and photo. Every outcome the
// guest has to know about or act on writes one row and asks for one push
// (./push.ts, through the one sender _shared/notifications/push.ts),
// whatever consumer_notify says: an `app` guest has no other channel, and a
// `call` guest can miss the ring. The row is written whatever the push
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
//   place_cancelled  the place called Mesita to cancel (eleven-a4)
//   change_proposed  the place asked to change the time or party size; the
//                    guest accepts or declines in the app (MESITA-4073)
//
// Best-effort: the row is a courtesy copy of state reservations
// already holds, so a failed insert is logged and swallowed — it never fails
// the run that recorded the outcome. A row that was not written is not pushed
// either: the push only ever repeats a row the list holds (MESITA-5621).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { sendReservationPush } from "./push.ts";

/** The kinds Me › Notifications renders as reservation rows. */
export const RESERVATION_NOTIFICATION_KINDS = ["reservation", "booking"] as const;

/** Every kind Me › Notifications lists: the reservation kinds and
 *  credit_ready (Pending credit turned Available, written in SQL by
 *  wallet_notify_ready_credit from the settle cron, MESITA-3293). */
// ticket_ended (MESITA-5230): a pay handshake one side left; _shared/bills/pay-bill-end.ts (tellGuest) writes it.
// credit_arrived (MESITA-5757): a voucher purchase credited, written in SQL by
// wallet_credit_purchase, once per purchase.
// bill_paid (MESITA-5809): a bill paid, written in SQL by pay_bill_pay, once per bill.
// premier_renewal (MESITA-6471): a Premier year renews in seven days, written in SQL by premier_renewal_remind.
// premier_renewal_failed · premier_ended (MESITA-6472): the payer's Premier
// renewal failed, or Stripe's retries ran out; premier_subscription_notice.
// premier_take_over (MESITA-6479): to the owner, a guest's Premier ended with
// no take-over; premier_take_over_notice.
// credit_locked · commerce_ended (MESITA-7124): a place's Commerce account
// ended, to each guest with credit there and to its team; commerce_account_terminate.
// guarantor_debt (MESITA-7130): the same end, to who signed as its guarantor, when it owes.
// refund_not_recovered (MESITA-7180): staff could not recover a Refund's money; a trigger of 20270205001500.
// refund_funded · refund_paid · refund_returned · bank_changed (MESITA-7131):
// the restaurant paid for a guest's Refund, it was paid, it did not arrive,
// and their bank account changed; triggers of 20270203500000.
export const CONSUMER_NOTIFICATION_KINDS = [
  ...RESERVATION_NOTIFICATION_KINDS,
  "credit_ready",
  "ticket_ended",
  "credit_arrived",
  "bill_paid",
  "premier_renewal",
  "premier_renewal_failed",
  "premier_ended",
  "premier_take_over",
  "credit_locked",
  "commerce_ended",
  "guarantor_debt",
  "refund_funded",
  "refund_not_recovered",
  "refund_paid",
  "refund_returned",
  "bank_changed",
] as const;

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

/** One Me › Notifications row, as given; answers PostgREST's { error }. */
export async function insertConsumerNotification(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin.from("consumer_notifications").insert(row);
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
