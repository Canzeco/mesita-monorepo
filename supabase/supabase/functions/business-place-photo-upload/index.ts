// Supabase Edge Function — business-place-photo-upload
//
// MESITA-3504. Profile's Photos box: one photo in, its URL out. The owner or
// an editor (or a super-admin) uploads; a viewer gets 403 `viewer_only`;
// anyone else gets 404. The photo is
// stored in place-images under business/<place>/, saved in the 160/640/1280
// sizes screens load (MESITA-2966). It does NOT touch the gallery: the
// Profile save (business-place-update,
// `photos`) puts it there, so a photo uploaded and never saved shows nowhere.
// Each upload then sweeps the place's folder of uploads nothing shows any
// more, a day old or older (MESITA-6030, _shared/places/business-photo-sweep.ts).
//
// Before it is stored the photo passes Admin › Settings › Places › Edition
// (MESITA-6908, _shared/places/business-photo-store.ts): its largest size,
// then OpenAI's moderation. A flagged photo answers 422 `photo_refused` and
// stores nothing; a check that could not run answers 503
// `photo_check_unavailable`.
//
// Body: multipart/form-data { place_id: uuid, file: JPG | PNG | WEBP, up to Edition's largest photo (8 MB at most, the bucket's own limit) }
// Response: { ok: true, url }
//   400 not multipart, bad place_id, no file, `not_a_photo` (the bytes are not
//   JPG/PNG/WEBP) or `photo_too_large` (empty or over the cap; 413 when the
//   declared body is already too big, before it is read) · 500 the upload
//   failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { photoTooLarge, storeBusinessPhoto } from "../_shared/places/business-photo-store.ts";
import { loadEditionConfig } from "../_shared/edition/edition-config.ts";

const FORM_OVERHEAD_BYTES = 64 * 1024;

serveJson("business-place-photo-upload", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;

  // Refuse an oversized body before it is read: the file's cap plus room for the form's other parts.
  const config = await loadEditionConfig(admin);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > config.max_photo_mb * 1024 * 1024 + FORM_OVERHEAD_BYTES) {
    return photoTooLarge(config.max_photo_mb, 413);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ ok: false, error: "send multipart/form-data with place_id and file" }, 400);
  }
  const placeId = form.get("place_id");
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused();

  const file = form.get("file");
  if (!(file instanceof File)) return json({ ok: false, error: "file is required" }, 400);
  return await storeBusinessPhoto({ admin, supabaseUrl: env.url, userId: user.id }, placeId, file, { config });
});
