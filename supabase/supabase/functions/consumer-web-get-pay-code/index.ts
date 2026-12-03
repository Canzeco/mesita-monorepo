// Supabase Edge Function — consumer-web-get-pay-code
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
//             typing: { bill_cents, tip_cents, step } | null,
//             server_time }
//   bill.left_by (MESITA-5230): guest | waiter, the side that left mid-handshake.
//   bill.deadline_at, bill.ended_by (MESITA-5236): the ticket's clock (also
//   expires_at) and who ended it: guest | waiter | timer.
//   typing (MESITA-4883): what the waiter is typing now, before a bill is sent.
//   401 sign_in

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readGuestPayCode } from "../_shared/bills/guest-bill.ts";

serveJson("consumer-web-get-pay-code", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { mint, bill_id: billId, place_id: placeId } = bodyRes.body;

  try {
    return await readGuestPayCode(admin, user, { mint, billId, placeId });
  } catch (err) {
    return failWithRequestId("consumer-web-get-pay-code", "Couldn't load your QR. Try again.", err);
  }
});
