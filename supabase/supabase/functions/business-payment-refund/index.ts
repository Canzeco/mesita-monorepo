// Supabase Edge Function — business-payment-refund
//
// MESITA-3381: the place's owner refunds one payment of their own place,
// full or partial, from Business › Payments. A voucher purchase is refunded
// by Mesita staff only, to correct an error (MESITA-5558, Genesis A6: no
// refunds on vouchers); the owner gets 403 `staff_only`. The same
// path as the operator's admin-payment-refund (MESITA-3307): each Stripe
// refund is keyed by a wallet_refund_attempts row (Idempotency-Key) with
// Stripe-Account on the place's connected account; a payment refunds its card
// part (card + tip) first, then its credit part as credit at once. The guest's
// credit reverses by wallet_refund_purchase's rule. The owner and Mesita staff
// only: an editor gets 403 `forbidden`, a row of another place 404 `gone`.
//
// Body: { place_id: uuid, kind: "purchase" | "payment", id: uuid, amount_cents?: int }
// Response: { ok, card_refunded_cents, credit_refunded_cents, status }
// Errors: 400 shape · 403 forbidden, staff_only · 404 gone · 409 nothing_to_refund,
//         not_configured · 502 refund_failed (+stripe_code) · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import {
  handleRefund,
  ownerRefundReply,
  refuseOwnerPurchaseRefund,
  refuseSignedBill,
} from "../_shared/wallet/refund-handler.ts";

serveJson("business-payment-refund", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, kind, id, amount_cents: amount } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if ((kind !== "purchase" && kind !== "payment") || !isUuid(id)) {
    return json({ ok: false, error: "kind must be purchase or payment and id a uuid" }, 400);
  }
  if (amount !== undefined && amount !== null && (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0)) {
    return json({ ok: false, code: "amount_required", error: "amount_cents must be a positive integer" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) {
    return json({ ok: false, code: "forbidden", error: "Only the place's owner refunds its payments" }, 403);
  }
  const staffOnly = refuseOwnerPurchaseRefund(kind, access.role);
  if (staffOnly) {
    console.log("money_refund_owner", JSON.stringify({ kind, id, place_id: placeId, actor: user.id, ok: false, code: "staff_only" }));
    return staffOnly;
  }

  return await handleRefund({ admin, actor: user.id }, { kind, id }, {
    placeId,
    amountCents: amount ?? undefined,
    stripeUpFront: false,
    otherModeError: "This row belongs to the other Stripe mode",
    refuse: refuseSignedBill(admin, kind, id),
    reply: ownerRefundReply(kind, id, placeId, user.id),
  });
});
