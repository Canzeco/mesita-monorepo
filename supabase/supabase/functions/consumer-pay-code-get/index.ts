// Supabase Edge Function — consumer-pay-code-get
//
// MESITA-4823 (waiter-led pay, _shared/bills/pay-bill.ts): the guest's one QR and
// the guest's poll. `mint: true` makes a new QR token (the
// screen asks when it opens and before they expire); a poll never mints.
// `bill_id` is the bill the screen already shows; without it, or once it ended
// unpaid and a newer one was sent, the answer is the
// newest bill that is not over.
//
// Body: { mint?: boolean, bill_id?: uuid }
// Response: { ok: true, code: { url, expires_at } | null (only when minted),
//             bill: { id, state, version, currency, bill_cents, tip_cents,
//                     quote, expires_at, attempt_id, tab_id, test_mode,
//                     place: { id, name, photo_url } } | null,
//             typing: null,
//             server_time }
//   bill.left_by (MESITA-5230): guest | waiter, the side that left mid-handshake.
//   bill.deadline_at, bill.ended_by (MESITA-5236): the ticket's clock (also
//   expires_at) and who ended it: guest | waiter | timer.
//   bill.topic (MESITA-5740): the bill's public Realtime topic
//   bill:<channel_key> while the bill runs and the flag bill_realtime is on,
//   else null. An event on it means "read me again"; this read decides.
//   bill.ticket_status, bill.cancel_reason (MESITA-5543): the bill's status in
//   the ticket catalog (in_progress | completed | cancelled) and, on a
//   cancelled one, why (not_my_bill | guest_cancelled | waiter_cancelled |
//   timed_out | guest_disconnected | waiter_disconnected | closed); else null.
//   `state` stays the handshake's step.
//   typing: always null (MESITA-5828), kept for the apps that read it; the
//   waiter's digits travel only as the bill topic's `typing` event (MESITA-5812).
//   bill.card_pay (MESITA-6656): on the Payment step (sent), whether the
//   place takes Pay by card now (pay_cards On and its Stripe account
//   charging, bill-card.ts billCardGate); false elsewhere.
//   checkout_limit (MESITA-5762): true when a waiter's scan was refused in the
//   last two minutes for this guest's hourly checkout limit and no bill runs.
//   away (MESITA-5940): { away: true, bill_id } is the screen leaving (a
//   locked phone, another app) with that bill live: the guest is stamped seen
//   and their silence excused for the lock allowance (pay_bill_away). Answers
//   { ok: true, away_until } and nothing else. With at_table: true
//   (MESITA-7096) the guest is paying the waiter: excused for the whole ticket.
//   bill.not_received (MESITA-7096): the waiter tapped "Not yet" on their "I
//   paid" and the bill is theirs again.
//   401 sign_in

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { guestAway, readGuestPayCode } from "../_shared/bills/guest-bill.ts";

serveJson("consumer-pay-code-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { mint, bill_id: billId, place_id: placeId, away, at_table: atTable } = bodyRes.body;
  // MESITA-7700: with Payments off no new bill starts. A bill already open
  // (bill_id) is money in flight and keeps answering.
  if (!billId) {
    const off = await capabilityRefusal(admin, "payments");
    if (off) return off;
  }

  try {
    if (away === true) return await guestAway(admin, user, billId, atTable === true);
    return await readGuestPayCode(admin, user, { mint, billId, placeId });
  } catch (err) {
    return failWithRequestId("consumer-pay-code-get", "Couldn't load your QR. Try again.", err);
  }
});
