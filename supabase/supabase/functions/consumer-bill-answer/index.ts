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
//   other_way the guest left the bank's check of a card Pay (MESITA-6799):
//             the charge is cancelled at Stripe, then the bill is open again.
//             outcome: released | paid | already
//
//   accept + tender card (MESITA-6653, DORMANT behind the place's pay_cards):
//             the guest's Pay by a saved card, a direct charge on the place's
//             account with no Mesita fee (_shared/bills/bill-card.ts): the
//             credit first, the card for the rest and the tip
//
// Body: { bill_id, action: accept | decline | not_mine | cancel | other_way,
//         version?, use_credits? (accept; false spends no credit, MESITA-7096),
//         tender?: "card", card_pm_id?: pm_… (with tender card) }
// Response: { ok: true, outcome, attempt_id?, tab_id?, status?, card? }
//   card: { status: succeeded | processing | requires_action, payment_intent_id,
//           client_secret?, stripe_account?, publishable_key? }
//   409 card_off | no_account | card_minimum | received | nothing_to_charge |
//   card_declined (+ version, decline_code) | card_needs_auth | in_progress ·
//   404 card_not_found · 502 card_failed
//   400 bad_request · 401 sign_in · 404 gone · 409 quote_changed (+version) |
//   expired | ended | cancelled | declined | accepted | too_many_open | already_final |
//   paid | confirming · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { answerBill, answerBillCard, leaveCard } from "../_shared/bills/guest-bill.ts";
import { isPaymentMethodId } from "../_shared/bills/tab-card.ts";

serveJson("consumer-bill-answer", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { bill_id: billId, action, version, tender, card_pm_id: cardPmId, use_credits: useCredits } = bodyRes.body;
  const versioned = action === "accept" || action === "decline";
  const card = action === "accept" && tender === "card";
  if (
    !isUuid(billId) || !["accept", "decline", "not_mine", "cancel", "other_way"].includes(String(action)) ||
    (versioned && !Number.isInteger(version)) ||
    (useCredits !== undefined && useCredits !== null && typeof useCredits !== "boolean") ||
    (tender !== undefined && tender !== null && !card) || (card && !isPaymentMethodId(cardPmId))
  ) {
    return json({ ok: false, code: "bad_request", error: "That is not an answer to a bill" }, 400);
  }

  try {
    if (card) return await answerBillCard(admin, user, { billId, version: version as number, cardPmId: cardPmId as string, useCredits: useCredits !== false });
    if (action === "other_way") return await leaveCard(admin, user, billId);
    return await answerBill(admin, user, { billId, action, version, useCredits: useCredits !== false });
  } catch (err) {
    return failWithRequestId("consumer-bill-answer", "Couldn't send your answer. Try again.", err);
  }
});
