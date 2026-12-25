// Supabase Edge Function — business-place-advances-list
//
// Business › Activity › Funding (MESITA-7762): what Mesita paid this place
// ahead for a Mesita Capital purchase, newest first, and how much of its credit is sold
// (_shared/business/advances-list.ts). The money went by bank, outside
// Stripe; this reads the record and moves nothing. The owner and Mesita staff
// only. 404 `not_available` while the flag `special_vouchers` is off.
//
// Body: { place_id }
// Response: { ok, timezone, advances: [{ id, recorded_at, paid_cents,
//   face_cents, sold_cents (all three null: paid to another owner than the
//   place's owner now, MESITA-7767), currency, status }] }

import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { listPlaceAdvances } from "../_shared/business/advances-list.ts";

serveJson("business-place-advances-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (!(await flagOn(admin, "special_vouchers"))) return json({ ok: false, code: "not_available", error: "Advances aren't available yet" }, 404);

  const place = await readBoostPlace(admin, placeId);
  if (!place.ok) return json({ ok: false, error: place.error }, 500);
  return await listPlaceAdvances(admin, { placeId, livemode: paymentsLivemode(), timezone: place.place?.timezone ?? null });
});
