// business-place-photo-upload's work past the door (MESITA-3504): one photo
// a person picked for a place, checked and stored. The photo passes the
// Edition settings first (MESITA-6908): its size against the page's limit,
// then OpenAI's moderation. A refused photo is never written to Storage.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import { type CheckDeps, checkPhoto, refusalResponse } from "../edition/check.ts";
import { type EditionConfig, loadEditionConfig } from "../edition/edition-config.ts";
import { businessPhotoPrefix } from "./place-media-update.ts";
import { sweepBusinessPhotos } from "./business-photo-sweep.ts";
import { savePhotoSizes } from "./photo-sizes.ts";
import { photoObjectPath, sniffImageType } from "./photo-upload.ts";

const BUCKET = "place-images";

export function photoTooLarge(maxMb: number, status = 400): Response {
  return json({ ok: false, code: "photo_too_large", max_mb: maxMb, error: `A photo can be up to ${maxMb} MB` }, status);
}

export type StorePhotoDeps = CheckDeps & {
  /** The settings, when the door already read them for its body cap. */
  config?: EditionConfig;
  /** The sizes and the sweep, run after the answer. Tests pass a no-op. */
  after?: (task: Promise<unknown>) => void;
};

export async function storeBusinessPhoto(
  ctx: { admin: SupabaseClient; supabaseUrl: string; userId: string },
  placeId: string,
  file: File,
  deps: StorePhotoDeps = {},
): Promise<Response> {
  const { admin, supabaseUrl, userId } = ctx;
  const config = deps.config ?? await loadEditionConfig(admin);
  if (file.size === 0 || file.size > config.max_photo_mb * 1024 * 1024) return photoTooLarge(config.max_photo_mb);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) return json({ ok: false, code: "not_a_photo", error: "Use a JPG, PNG or WEBP photo" }, 400);

  // Before anything is stored: a flagged photo, or one the check could not
  // read, never reaches the bucket.
  const verdict = await checkPhoto(admin, { door: "place-photo", userId, placeId }, { bytes, mime: type.mime }, { ...deps, config });
  const refused = refusalResponse("photo", verdict);
  if (refused) return refused;

  const path = photoObjectPath(placeId, type.ext);
  const { error: upErr } = await admin.storage.from(BUCKET).upload(path, bytes, {
    contentType: type.mime,
    upsert: false,
    cacheControl: "31536000",
  });
  if (upErr) return json({ ok: false, error: `upload: ${upErr.message}` }, 500);

  const url = `${businessPhotoPrefix(supabaseUrl, placeId)}${path.slice(`business/${placeId}/`.length)}`;
  const after = deps.after ?? runInBackground;
  after(savePhotoSizes(admin, supabaseUrl, BUCKET, path));
  after(
    sweepBusinessPhotos(admin, supabaseUrl, placeId).then((r) => {
      if (r.error) console.error(`[business-place-photo-upload] sweep: ${r.error}`);
    }),
  );
  return json({ ok: true, url });
}
