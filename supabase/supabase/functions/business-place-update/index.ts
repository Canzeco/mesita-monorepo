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
import { runInBackground } from "../_shared/core/background.ts";
import { runReviewsUpdate } from "../_shared/places/reviews-update.ts";
import { readPlaces } from "../_shared/places/place-read.ts";

/** A place synced less than this long ago is not synced again by a link save. */
const REVIEWS_COOLDOWN_MS = 10 * 60 * 1000;

function syncedRecently(sourceSync: unknown, now = Date.now()): boolean {
  if (!sourceSync || typeof sourceSync !== "object") return false;
  const at = Date.parse(String((sourceSync as Record<string, unknown>).lastSyncedAt ?? ""));
  return Number.isFinite(at) && now - at < REVIEWS_COOLDOWN_MS;
}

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

  // A new Instagram or Facebook link runs Update Reviews (Pato, MESITA-3161:
  // "sync is triggered each time someone changes the facebook or instagram
  // link"), after the save answers. Compared with the row before the save.
  const body = bodyRes.body;
  const linkTouched = "instagram_url" in body || "facebook_url" in body;
  const { data: before, error: beforeError } = linkTouched
    ? await readPlaces(admin, "instagram_url, facebook_url, source_sync", { raw: true }).eq("id", placeId).maybeSingle()
    : { data: null, error: null };
  if (beforeError) console.error(`[business-place-update] link pre-read failed, no Update Reviews: ${beforeError.message}`);

  const res = await applyPlaceUpdate(admin, body, {
    actor: access.role === "superadmin" ? "admin" : "owner",
    userId: user.id,
    source: "business-place-update",
  });

  const norm = (v: unknown) => (typeof v === "string" ? v.trim() : "") || null;
  const changed = linkTouched && !beforeError && res.ok && !syncedRecently(before?.source_sync) && (
    ("instagram_url" in body && norm(body.instagram_url) !== norm(before?.instagram_url)) ||
    ("facebook_url" in body && norm(body.facebook_url) !== norm(before?.facebook_url))
  );
  if (changed) {
    runInBackground(
      runReviewsUpdate(admin, placeId).then((r) => {
        if (!r.ok) console.error(`[business-place-update] the link change's Update Reviews did not run: ${r.error}`);
      }),
    );
  }
  return res;
});
