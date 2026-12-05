// Supabase Edge Function — consumer-voucher-cancel
//
// MESITA-5145, the Pay Bill offer: "Pay by card instead" once a Prepay has
// been processing for 60 seconds. It cancels the purchase's PaymentIntent on
// the place's account FIRST and releases the row only when Stripe says
// canceled, so the guest never pays the bill twice. A PaymentIntent that
// already succeeded answers credited (the credit is written now, once, and
// applies to the bill, re-priced at once, MESITA-5422). Two cases answer
// 409 in_progress, and neither cancels, credits nor releases anything: a
// PaymentIntent the bank is still processing, and a purchase under review
// that was never paid (`needs_review`, `paid_at` null, MESITA-5611), which
// Admin's retry settle decides. Only the signed-in guest's own purchase.
// Money code: pinned by _shared/wallet/voucher-purchase.test.ts.
//
// Body: { purchase_id: uuid }
// Response: { ok: true, purchase_id, result: cancelled | credited }
// Refusals: 400 bad_body (field=purchase_id) · 401 sign_in · 404 not_found ·
//   409 in_progress (the bank is still processing, or under review) · 503 payments not configured · 502 stripe_unreachable

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { purchaseStore } from "../_shared/wallet/purchase-pi.ts";
import { cancelPurchase } from "../_shared/wallet/voucher-purchase.ts";
import { paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { requoteLiveBill } from "../_shared/bills/pay-bill.ts";

serveJson("consumer-voucher-cancel", async (req) => {
  const ctx = await requireConsumerRequest(req, { suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const purchaseId = bodyRes.body.purchase_id;
  if (!isUuid(purchaseId)) return json({ ok: false, code: "bad_body", field: "purchase_id", error: "purchase_id must be a uuid" }, 400);

  const store = purchaseStore(admin);
  const row = await store.read(purchaseId);
  if (!row || row.consumer_id !== user.id) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);
  // A basket's follower cancels through its lead (one PaymentIntent).
  const lead = row.basket_lead_id ? await store.read(row.basket_lead_id) : row;
  if (!lead) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);
  let res;
  try {
    res = await cancelPurchase(store, stripeClient(key), lead, Date.now());
  } catch (err) {
    console.error("[consumer-voucher-cancel] cancel", JSON.stringify({ purchase_id: lead.id, error: errorMessage(err) }));
    return json({ ok: false, code: "stripe_unreachable", error: "We couldn't reach the bank. Try again." }, 502);
  }
  console.log("[consumer-voucher-cancel]", JSON.stringify({ purchase_id: lead.id, result: res.result }));
  if (res.result === "in_progress") {
    return json({ ok: false, code: "in_progress", error: "This payment is still being confirmed. Wait a moment." }, 409);
  }
  // MESITA-5422: credited applies to the bill now, on both screens.
  if (res.result === "credited") await requoteLiveBill(admin, user.id, lead.place_id);
  return json({ ok: true, purchase_id: row.id, result: res.result });
});
