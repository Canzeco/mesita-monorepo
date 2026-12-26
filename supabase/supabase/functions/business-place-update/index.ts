// Supabase Edge Function — business-place-update
//
// MESITA-3103. The Business app's profile save. The same save as admin's
// (`_shared/places/place-update-apply.ts`): the owner or an editor may write
// only the profile a guest reads (OWNER_WRITABLE_FIELDS; any other key is
// refused whole with `not_owner_field`); a super-admin writes as admin does.
// A viewer gets 403 viewer_only (MESITA-6944); no seat at the place: 404.
//
// Body: UpdateBody (`id` is the place)
// Response: { ok: true, place, familyStored }
//
// A save that changes the Instagram or Facebook link runs Update Reviews in
// the background (MESITA-3161), at most once per place in ten minutes
// (source_sync.lastSyncedAt, which every Update Reviews run writes), and not
// at all when the row before the save could not be read.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { applyPlaceUpdate } from "../_shared/places/place-update-apply.ts";
import type { UpdateBody } from "../_shared/places/place-update.ts";
import { saveThenUpdateReviewsOnLinkChange } from "../_shared/places/reviews-update.ts";

serveJson("business-place-update", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<UpdateBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.id;
  if (!isUuid(placeId)) return json({ ok: false, error: "id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused();

  // The save, with the link rule around it: the row is read before the save
  // and Update Reviews starts after it answers ok.
  const body = bodyRes.body;
  return await saveThenUpdateReviewsOnLinkChange(admin, placeId, body, () =>
    applyPlaceUpdate(admin, body, {
      actor: access.role === "superadmin" ? "admin" : "owner",
      userId: user.id,
      source: "business-place-update",
    }));
});
