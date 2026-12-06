// Supabase Edge Function — business-waiter-sessions-revoke
//
// MESITA-6209 (from MESITA-6165): the owner signs every waiter's phone out of
// a place. A waiter's scan token lives three hours and carries the place's
// scan epoch; this adds one to the epoch (place_scan_epoch_bump), so every
// token minted before it is refused (scan_needed) and the waiters scan the
// guest's QR again. Bills already open are untouched. Only who manages the
// place (the owner, Mesita staff).
//
// Body: { place_id }
// Response: { ok: true, epoch }
// Errors: bad_request 400 · owner_only 403 · not_found 404 (no such place for you)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("business-waiter-sessions-revoke", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const { data, error } = await admin.rpc("place_scan_epoch_bump", { p_place_id: placeId, p_by: user.id });
  if (error) throw new Error(`place_scan_epoch_bump: ${error.message}`);
  if (typeof data !== "number") return json({ ok: false, code: "not_found", error: "No such place" }, 404);
  console.log("[business-waiter-sessions-revoke]", JSON.stringify({ place_id: placeId, by: user.id, role: access.role, epoch: data }));
  return json({ ok: true, epoch: data });
});
