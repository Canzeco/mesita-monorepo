// Supabase Edge Function — business-credit-line-accept
//
// MESITA-6751 (Pato, MESITA-6702): Business › Payments "Accept" on a credit
// line Mesita approved. The Commerce agreement is the one signature; this is the
// recorded acceptance of the amount. The ECB rate of the day, its date and
// source, the local amount and the credit line terms version are fixed on
// the row at this click, with who clicked, when, the IP and the user agent
// (place_credit_line_accept, under the row lock), and the line is live from
// then. An approved line not yet accepted adds nothing to the place's limit.
// Idempotent: a line already accepted answers itself.
//
// Owner (or Mesita staff) only. The place's Stripe account must still charge
// in this server's mode and its Commerce agreement must be signed at the current
// version (_shared/business/onboarding-state.ts, fresh).
//
// Body: { place_id, line_id, fx_date: "YYYY-MM-DD" (the rate date the box
//         showed), terms_version (the terms version the box showed) }
// Response: { ok: true, replay, line: CreditLineView }
// Errors (code · HTTP): bad_request 400 · not_owner 403 · not_found 404 ·
//   not_approved 409 (status: the line is pending, rejected, withdrawn,
//   ended or not waiting) · currency_mismatch 409 · stripe_not_charging 409 ·
//   needs_contract 409 · terms_changed 409 (terms_version, the current one) ·
//   fx_unavailable 503 (retry_after_s) · fx_stale 503 · rate_changed 409
//   (fx_rate, fx_date, local_cents: the day's amount, to read and accept)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { creditLineError } from "../_shared/business/credit-lines.ts";
import { parseCreditLineAccept } from "../_shared/business/credit-lines-parse.ts";
import { sendCreditLineAccept } from "../_shared/business/credit-line-accept.ts";

serveJson("business-credit-line-accept", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  const parsed = parseCreditLineAccept(bodyRes.body);
  if ("code" in parsed) return creditLineError(parsed.code, parsed.error);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  return await sendCreditLineAccept(admin, { placeId, user, isOwner: canManage(access.role), headers: req.headers }, parsed);
});
