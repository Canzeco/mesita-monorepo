// Supabase Edge Function — business-payment-account-confirm
//
// MESITA-7108: Business › Payments, "Keep this account". After a place changes
// hands, card sales pause until the new owner keeps the connected Stripe
// account (this door) or connects another (business-payment-onboarding-start
// with `replace`). The owner, or Mesita staff for them.
//
// Body: { place_id: uuid }
// Response: { ok: true }
// Errors: 409 { ok: false, code: "no_account", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { confirmPaymentAccount } from "../_shared/business/connect-onboarding.ts";

serveJson("business-payment-account-confirm", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  return await confirmPaymentAccount(admin, { placeId, user, role: access.role });
});
