// Supabase Edge Function — consumer-web-answer-bill
//
// MESITA-4823 (waiter-led pay): the guest's answer to the waiter's bill.
//   accept    the guest's Pay (pay_bill_accept): holds the credits, and closes
//             the bill when the waiter already tapped Receive (MESITA-4889);
//             the version is the one on screen
//   decline   back to the waiter, who fixes it; `not_mine` ends it and kills
//             the QR that phone scanned
//   cancel    the guest's ✕ (MESITA-5236): ends the ticket for both sides in
//             any live state, through endTicket; an accepted bill's held
//             credits come back
//
// Body: { bill_id, action: accept | decline | not_mine | cancel, version? }
// Response: { ok: true, outcome, attempt_id?, tab_id?, status? }
//   400 bad_request · 401 sign_in · 404 gone · 409 quote_changed (+version) |
//   expired | ended | cancelled | declined | accepted | too_many_open | already_final |
//   paid | confirming · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { answerBill } from "../_shared/bills/guest-bill.ts";

serveJson("consumer-web-answer-bill", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { bill_id: billId, action, version } = bodyRes.body;
  const versioned = action === "accept" || action === "decline";
  if (
    !isUuid(billId) || !["accept", "decline", "not_mine", "cancel"].includes(String(action)) ||
    (versioned && !Number.isInteger(version))
  ) {
    return json({ ok: false, code: "bad_request", error: "That is not an answer to a bill" }, 400);
  }

  try {
    return await answerBill(admin, user, { billId, action, version });
  } catch (err) {
    return failWithRequestId("consumer-web-answer-bill", "Couldn't send your answer. Try again.", err);
  }
});
