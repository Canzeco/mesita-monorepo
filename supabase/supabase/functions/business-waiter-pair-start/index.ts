// Supabase Edge Function — business-waiter-pair-start
//
// MESITA-6780: the owner (or Mesita staff) pairs a waiter phone. This answers
// a pairing link, good for 15 minutes, that pairs one phone once; Business
// shows it as a QR the waiter phone scans (service-phone-pair).
//
// Body: { place_id: uuid }
// Response: { ok: true, pair_url, expires_at }   403 owner_only · 409 too_many

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { scanTokenSecret } from "../_shared/bills/scan-token.ts";
import { listWaiterPhones, mintPairToken, pairUrl, WAITER_PHONES_MAX } from "../_shared/bills/waiter-phones.ts";

serveJson("business-waiter-pair-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  try {
    if ((await listWaiterPhones(admin, placeId)).length >= WAITER_PHONES_MAX) {
      return json({ ok: false, code: "too_many", error: `A place pairs at most ${WAITER_PHONES_MAX} phones. Remove one first.` }, 409);
    }
    const { token, expiresAt } = await mintPairToken(scanTokenSecret(env.serviceKey), placeId, Date.now());
    return json({ ok: true, pair_url: pairUrl(token), expires_at: expiresAt });
  } catch (err) {
    return failWithRequestId("business-waiter-pair-start", "Couldn't start pairing. Try again.", err);
  }
});
