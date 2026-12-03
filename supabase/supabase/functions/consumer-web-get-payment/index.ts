// Supabase Edge Function — consumer-web-get-payment
//
// MESITA-3304 (W2a): one of the signed-in guest's payments, so
// /pay?payment=<id> shows its proof again after a reload or from the
// Wallet's history, and the Pay page can see when staff marked it seen.
// A refunded payment still answers and reads Refunded.
//
// MESITA-3305 (W2b): a payment with a card part is settled on this read
// when it is still open: the guest comes back from Checkout to
// /pay?payment=<id>, the session is read on the place's connected account
// and, when Stripe says paid, the hold becomes the spend (the same RPC the
// receiver and the cron call). An open one answers status `open` with the
// Checkout url to resume and its expiry; an expired or failed one answers
// its status with no proof.
//
// Body: { payment_id: uuid }
// MESITA-3539: the proof also answers the ticket the guest typed, how much
// was refunded (card + tip, wallet_payments.refunded_cents) and the place's
// marks (Premier tier, Mesita Payments) beside its name.
//
// Response: { ok: true, payment_id, place: { id, name, marks?: { tier, mesita_pay } },
//             status, amount_cents, credit_cents, card_cents, tip_cents,
//             currency, paid_at | null, proof_seen_at,
//             proof: { token, url } | null, ticket | null, refunded_cents,
//             url?: string | null, expires_at?: string | null, test_mode }
// MESITA-3545: also outside_cents and expires_at (a bill being paid to the
// waiter waits for Received until then).
//
//   401 sign_in · 404 gone (not theirs)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readGuestPayment } from "../_shared/bills/payment-poll.ts";

serveJson("consumer-web-get-payment", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to see your payment" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const paymentId = bodyRes.body.payment_id;
  if (!isUuid(paymentId)) return json({ ok: false, error: "payment_id must be a uuid" }, 400);

  return await readGuestPayment(admin, user, paymentId);
});
