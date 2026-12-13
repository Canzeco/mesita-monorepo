// Supabase Edge Function — business-waiter-phones-list
//
// MESITA-6780: the waiter phones paired with a place, oldest first. Any member
// of the place may read them; only the owner (or staff) pairs or removes.
//
// Body: { place_id: uuid }
// Response: { ok: true, can_manage, phones: [{ id, label, paired_at, last_seen_at }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { listWaiterPhones } from "../_shared/bills/waiter-phones.ts";

serveJson("business-waiter-phones-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  try {
    return json({ ok: true, can_manage: canManage(access.role), phones: await listWaiterPhones(admin, placeId) });
  } catch (err) {
    return failWithRequestId("business-waiter-phones-list", "Couldn't read the waiter phones. Try again.", err);
  }
});
