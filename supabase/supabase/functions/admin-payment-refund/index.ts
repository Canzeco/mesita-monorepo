// Supabase Edge Function — admin-payment-refund
//
// MESITA-5413 (named by MESITA-3307): Admin › Money issues "Refund". Pato
// refunds one voucher purchase or one payment of any place, in full
// (money-admin.ts refundPurchase / refundPayment). It is the only refund door
// (MESITA-6064, Genesis A6.5): a place's owner has none. Each Stripe refund
// is keyed by a wallet_refund_attempts row (Idempotency-Key) with Stripe-Account, and the
// ledger is written by the same RPCs the Connect receiver calls.
//
// A purchase whose credit the guest already spent, even in part, is refused
// with credit_spent and the amount spent: a full reversal would push the
// guest's balance below zero (read again under the guest's wallet lock before
// Stripe is asked, MESITA-6199). Resolve those with the guest and Mark resolved.
//
// Body: { kind: "purchase" | "payment", id: uuid }
// Response: { ok, card_refunded_cents, credit_refunded_cents, status }
// Errors: 400 bad_request · 404 gone · 409 credit_spent (+spent_cents),
//         nothing_to_refund, refund_in_progress, not_configured (the other
//         Stripe mode's row) · 502 refund_failed (+stripe_code) |
//         refund_pending_unknown (an unexpected throw: reload before retrying)
//         · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { adminRefundReply, handleRefund, refuseSpentCredit } from "../_shared/wallet/refund-handler.ts";

serveJson("admin-payment-refund", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { kind, id } = bodyRes.body;
  if ((kind !== "purchase" && kind !== "payment") || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "kind must be purchase or payment, and id an id" }, 400);
  }

  return await handleRefund({ admin, actor: ctx.user.id }, { kind, id }, {
    stripeUpFront: true,
    otherModeError: "That row belongs to the other Stripe mode",
    refuse: refuseSpentCredit(admin, kind),
    holdSpentCredit: true,
    catchUnknownAs: "[admin-payment-refund]",
    reply: adminRefundReply(kind, id, ctx.user.id),
  });
});
