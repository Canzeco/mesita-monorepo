// What both screens read of a bill (MESITA-4889): the guest's and the
// waiter's view of one pay_bills row. Pure.

import type { PayBillGrace } from "../wallet/money-config.ts";
import { billState, type BillRow, billTicket } from "./pay-bill.ts";
import { otherQuiet } from "./pay-bill-quiet.ts";

const view = (b: BillRow, nowMs: number) => ({
  id: b.id,
  state: billState(b, nowMs),
  // The catalog's status and the reason of a Cancelled one (MESITA-5543).
  // `state` stays: it is the handshake's step, and installed builds read it.
  ...billTicket(b, nowMs),
  version: b.version,
  currency: b.currency,
  bill_cents: b.bill_cents,
  tip_cents: b.tip_cents,
  // One clock (MESITA-5236). expires_at stays for installed phone builds.
  expires_at: b.deadline_at,
  deadline_at: b.deadline_at,
  updated_at: b.updated_at,
  test_mode: !b.livemode,
  // MESITA-7096: the waiter tapped "Not yet" on this guest's "I paid".
  not_received: b.status === "sent" && !!b.not_received_at,
  // No waiter taps before the guest any more; kept for installed apps.
  waiter_ready: false,
  took_cents: null,
  left_by: b.left_by ?? null,
  ended_by: b.ended_by ?? null,
  not_mine: b.not_mine ?? false,
  // A PAYMENT STUCK IN CONFIRMING (MESITA-5274): past the review cap Mesita
  // settles it by hand; both phones say so instead of a spinner forever.
  checking: billState(b, nowMs) === "confirming" && !!b.needs_review_at,
  // MESITA-6653: how the guest paid (credits | card | cash), null before Pay.
  // A card bill is Stripe's: the waiter collects nothing for it.
  tender: b.tender ?? null,
});

/** The guest's read: every number they accept. Pure. */
export function guestBillView(b: BillRow, nowMs: number, grace: PayBillGrace) {
  return {
    ...view(b, nowMs),
    quote: b.status === "open" ? null : b.quote,
    // The app's two ids for a bill it accepted and a bill paid: one row now.
    attempt_id: b.tender ? b.id : null,
    tab_id: b.status === "paid" ? b.id : null,
    // The receipt's date and time (MESITA-7096).
    paid_at: b.paid_at ?? null,
    other_quiet: otherQuiet(b, "guest", nowMs, grace),
  };
}

/** The waiter's read: what to collect and why, from the moment it is sent
 *  (MESITA-4889). Never the cashback. `topic` is liveBillTopic's answer
 *  (MESITA-5740): the bill's Realtime topic, or null. Pure. */
export function staffBillView(b: BillRow, nowMs: number, grace: PayBillGrace, topic: string | null = null) {
  const q = b.status === "accepted" || b.status === "paid" || b.status === "sent" ? b.quote : null;
  // MESITA-6653: a card bill (paid by card through Mesita) has nothing to
  // collect at the table: its outside part is the card's.
  const card = b.tender === "card" && (b.status === "accepted" || b.status === "paid");
  return {
    ...view(b, nowMs),
    credit_cents: q?.credit_cents ?? 0,
    outside_bill_cents: card ? 0 : q?.outside_bill_cents ?? null,
    outside_cents: card ? 0 : q?.outside_cents ?? null,
    card_cents: card ? b.card_cents ?? null : null,
    other_quiet: otherQuiet(b, "waiter", nowMs, grace),
    topic,
  };
}
