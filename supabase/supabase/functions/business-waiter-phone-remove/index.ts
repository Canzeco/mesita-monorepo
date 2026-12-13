// Supabase Edge Function — business-waiter-phone-remove
//
// MESITA-6780: the owner (or Mesita staff) removes a paired waiter phone. Its
// key stops working, and the place's scan epoch is bumped so the scan token
// it holds dies too; the other paired phones sign in again silently.
//
// Body: { place_id: uuid, phone_id: uuid }
// Response: { ok: true }   403 owner_only · 404 not_found

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";

serveJson("business-waiter-phone-remove", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, phone_id: phoneId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(phoneId)) return json({ ok: false, error: "place_id and phone_id are required" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const removed = await admin.from("place_waiter_phones").update({ removed_at: new Date().toISOString(), removed_by: user.id })
    .eq("id", phoneId).eq("place_id", placeId).is("removed_at", null).select("id");
  if (removed.error) return failWithRequestId("business-waiter-phone-remove", "Couldn't remove the phone. Try again.", removed.error);
  if (!removed.data?.length) return json({ ok: false, code: "not_found", error: "Phone not found" }, 404);
  const bump = await admin.rpc("place_scan_epoch_bump", { p_place_id: placeId, p_by: user.id });
  if (bump.error) return failWithRequestId("business-waiter-phone-remove", "The phone is removed, but its open sign-in may last up to 3 hours.", bump.error);
  console.log("[business-waiter-phone-remove]", JSON.stringify({ place_id: placeId, phone_id: phoneId }));
  return json({ ok: true });
});
