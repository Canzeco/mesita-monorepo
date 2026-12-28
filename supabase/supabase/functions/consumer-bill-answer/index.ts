// Supabase Edge Function — consumer-bill-answer
//
// MESITA-4823 (waiter-led pay): the guest's answer to the waiter's bill.
//   accept    the guest's Pay (pay_bill_accept): credit that covers it all
//             pays it now (status closed); anything paid at the table is their
//             "I paid", holds the credit and waits for the waiter's "I
//             received" (status due). The version is the one on screen
//   decline   back to the waiter, who fixes it; `not_mine` ends it and kills
//             the QR that phone scanned
//   cancel    the guest's ✕ (MESITA-5236): ends the ticket for both sides in
//             any live state, through endTicket; an accepted bill's held
//             credits come back
//
// NO CARD PAYS A BILL (MESITA-8096, Pato 2026-12-27): credits pay it and the
// rest is paid outside Mesita. A phone from before then may still send
// `tender: "card"` or `other_way`: 409 card_off, and nothing is charged.
//
// Body: { bill_id, action: accept | decline | not_mine | cancel,
//         version?, use_credits? (accept; false spends no credit, MESITA-7096),
//         max_credit_cents? (accept; the credits on screen, never exceeded:
//         ones that land while the guest pays the waiter stay theirs) }
// Response: { ok: true, outcome, attempt_id?, tab_id?, status? }
//   400 bad_request · 401 sign_in · 404 gone · 409 quote_changed (+version) |
//   expired | ended | cancelled | declined | accepted | too_many_open | already_final |
//   paid | confirming | card_off · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { answerBill } from "../_shared/bills/guest-bill.ts";
import { readBillAnswer } from "../_shared/bills/pay-bill-input.ts";

serveJson("consumer-bill-answer", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const answer = readBillAnswer(bodyRes.body);
  if (!answer.ok) return json({ ok: false, code: answer.code, error: answer.error }, answer.status);

  try {
    return await answerBill(admin, user, answer);
  } catch (err) {
    return failWithRequestId("consumer-bill-answer", "Couldn't send your answer. Try again.", err);
  }
});
