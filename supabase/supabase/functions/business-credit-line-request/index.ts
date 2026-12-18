// Supabase Edge Function — business-credit-line-request
//
// MESITA-7407 (first MESITA-5409): Business › Commerce "Request your balance
// limit". One click: the owner picks the new total and sending it accepts the
// terms shown. Mesita approves or rejects it in Admin › Revisions › Approvals;
// an approved limit goes live once the place's Stripe account takes payments
// (_shared/business/credit-line-go-live.ts). Idempotent on request_id.
//
// Owner (or Mesita staff) only. The Commerce account's terms must be accepted
// at the current version; Stripe may be connected before or after.
// US$1,000 · 10,000 · 100,000 only, above the limit live today, and
// US$100,000 only from US$10,000. One request at a time per place and mode.
//
// Body: { place_id, request_id: uuid, usd_cents (the new total),
//         terms_version (the version of the text the box showed) }
//   A request_id this place already stored answers its stored row.
//   MESITA-5766: a new request takes one of the place's monthly request slots
//   (app_limits credit_requests_per_place_month) after every other guard; a
//   replay takes none.
// Response: { ok: true, replay, line: CreditLineView }
// Errors (code · HTTP): bad_request 400 · not_owner 403 · needs_contract 409 ·
//   amount_not_in_catalog 400 · limit_not_higher 409 (current_usd_cents) ·
//   size_locked 409 (needs_usd_cents) · currency_unsupported 409 ·
//   pending_exists 409 (line_id) · approved_waiting 409 (line_id) ·
//   terms_changed 409 (terms_version, the current one; retryable) ·
//   fx_unavailable 503 (retry_after_s) · fx_stale 503 ·
//   request_id_conflict 409 (line_id, usd_cents) · request_limit 429
//   (retry_at, when a slot frees)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { creditLineError } from "../_shared/business/credit-lines.ts";
import { parseCreditLineRequest } from "../_shared/business/credit-lines-parse.ts";
import { sendCreditLineRequest } from "../_shared/business/credit-line-send.ts";

serveJson("business-credit-line-request", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  const parsed = parseCreditLineRequest(bodyRes.body);
  if ("code" in parsed) return creditLineError(parsed.code, parsed.error, parsed.extra);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  return await sendCreditLineRequest(admin, { placeId, user, isOwner: canManage(access.role), headers: req.headers }, parsed);
});
