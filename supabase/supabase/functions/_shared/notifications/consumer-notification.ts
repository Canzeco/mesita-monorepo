// Me › Notifications — every kind the list shows, and the functions' one
// writer of consumer_notifications. Any domain writes through it; it imports
// no domain, so the imports point here (reservations/ and bills/ → notifications/).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** The kinds Me › Notifications renders as reservation rows. */
export const RESERVATION_NOTIFICATION_KINDS = ["reservation", "booking"] as const;

/** Every kind Me › Notifications lists: the reservation kinds and
 *  credit_ready (Pending credit turned Available, written in SQL by
 *  wallet_notify_ready_credit_rows from the settle cron, MESITA-3293). */
// ticket_ended (MESITA-5230): a pay handshake one side left; _shared/bills/pay-bill-end.ts (tellGuest) writes it.
// credit_arrived (MESITA-5757): a voucher purchase credited, written in SQL by
// wallet_credit_purchase, once per purchase.
// bill_paid (MESITA-5809): a bill paid, written in SQL by pay_bill_pay, once per bill.
// credit_locked · commerce_ended (MESITA-7124): a place's Partner account
// ended, to each guest with credit there and to its team; commerce_account_terminate.
// guarantor_debt (MESITA-7130): the same end, to who signed as its guarantor, when it owes.
// refund_not_recovered (MESITA-7180): staff could not recover a Refund's money; a trigger of 20270205001500.
// refund_funded · refund_paid · refund_returned · bank_changed (MESITA-7131):
// the restaurant paid for a guest's Refund, it was paid, it did not arrive,
// and their bank account changed; triggers of 20270203500000.
// bids_open (MESITA-7598): bids opened, to the guests who asked. Its writer
// (bid_interest_tell, admin-bid-interest-notify) ran once and is gone
// (MESITA-7602); the kind stays for the rows the phone draws.
export const CONSUMER_NOTIFICATION_KINDS = [
  ...RESERVATION_NOTIFICATION_KINDS,
  "credit_ready",
  "ticket_ended",
  "credit_arrived",
  "bill_paid",
  "credit_locked",
  "commerce_ended",
  "guarantor_debt",
  "refund_funded",
  "refund_not_recovered",
  "refund_paid",
  "refund_returned",
  "bank_changed",
  "bids_open",
  // MESITA-7658: guests reported the place closed or not taking their credit.
  "place_reported",
  // MESITA-8041: a place's own words to its card holders. Its sender is gone
  // (MESITA-8196); the kind stays for the rows the phone draws.
  "place_notice",
] as const;

/** One Me › Notifications row, as given; answers PostgREST's { error }. */
export async function insertConsumerNotification(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin.from("consumer_notifications").insert(row);
}
