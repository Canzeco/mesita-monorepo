// Supabase Edge Function — admin-place-closure-refund
//
// MESITA-6355: step 5 of the closure checklist (Docs › Credits › Closure).
// At a place that closed for good, staff refund one guest the unspent money
// they paid, to their card, and cancel the bonus. Works on an untouched and a
// partly spent purchase alike (_shared/wallet/closure-refund.ts has the
// rule). Only at a closed place; never offered to guests or owners.
//
// Body:     { place_id, consumer_id }
// Response: { ok: true, refunded_cents, cancelled_cents, currency }
// Errors:   400 bad_request · 404 not_found · 409 place_open, dispute_open,
//           nothing_to_refund, refund_in_progress, refund_left · 502
//           refund_failed (+stripe_code), refund_pending_unknown · 503
//           not_configured. Every refusal after a refund names refunded_cents.
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { closureRefund } from "../_shared/wallet/closure-refund.ts";

serveJson("admin-place-closure-refund", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, consumer_id: consumerId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(consumerId)) {
    return json({ ok: false, code: "bad_request", error: "place_id and consumer_id must be ids" }, 400);
  }
  return await closureRefund(ctx.admin, ctx.user.id, placeId, consumerId);
});
