// Copy an Instagram profile picture into a guest's avatar (MESITA-5233),
// shared by the DM check (webhook-instagram-message) and the guest's own
// "Use my Instagram photo" (consumer-profile-update, MESITA-5342). The
// copy is `consumer-avatars/<avatar_key>/instagram-photo-<ms>.<ext>` (the
// folder is the member's random avatar_key, never the auth user id,
// MESITA-6174; a row with no key falls back to the id).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { APIFY_ACTORS, runApifyActor } from "../integrations/apify/apify.ts";
import { readAvatarKey, writeConsumer } from "../consumers/consumer-doc.ts";
import { AVATAR_BUCKET, avatarObjectPath, checkPhotoUrl, downloadPhoto, isInstagramCopy } from "./instagram-photo.ts";
import { PHOTO_WIDTHS, savePhotoSizes, sizePath } from "../places/photo-sizes.ts";
import { type CheckDeps, checkPhoto } from "../edition/check.ts";

export type StoreDeps = {
  admin: SupabaseClient;
  supabaseUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  saveSizes?: (admin: SupabaseClient, url: string, bucket: string, path: string) => Promise<unknown>;
  /** Set by the guest's own "Use my Instagram photo" tap, a hand edit: the
   *  picture passes the Edition photo check before it is stored (MESITA-6908).
   *  The DM check's automatic copy leaves it unset and is not checked. */
  edition?: CheckDeps;
};

/** Copy an Instagram picture into the guest's avatar. Never throws; logs a
 *  reason. The write only lands while the yes stands and the avatar is still
 *  `before` (a race loses quietly). */
export async function storeInstagramPhoto(
  d: StoreDeps,
  consumerId: string,
  photoUrl: string,
  before: string | null,
): Promise<"copied" | "skipped"> {
  const fail = (reason: string, extra: Record<string, unknown> = {}) => {
    const line = JSON.stringify({ reason, consumer_id: consumerId, ...extra });
    if (reason === "race_lost") console.log("ig_photo_copy_failed", line);
    else console.error("ig_photo_copy_failed", line);
    return "skipped" as const;
  };
  const got = await downloadPhoto(photoUrl, d.fetchImpl ?? fetch);
  if (!got.ok) return fail(got.reason, got.status ? { http_status: got.status } : {});
  if (d.edition) {
    const verdict = await checkPhoto(
      d.admin,
      { door: "guest-instagram-photo", userId: consumerId, placeId: null },
      { bytes: got.bytes, mime: got.image.contentType },
      d.edition,
    );
    if (verdict.outcome !== "pass") return fail(`edition_${verdict.outcome}`);
  }
  const now = (d.now ?? (() => new Date()))();
  const avatarKey = await readAvatarKey(d.admin, consumerId);
  const path = `${avatarKey ?? consumerId}/instagram-photo-${now.getTime()}.${got.image.ext}`;
  const storage = d.admin.storage.from(AVATAR_BUCKET);
  const up = await storage.upload(path, got.bytes, { contentType: got.image.contentType, upsert: false });
  if (up.error) return fail("upload", { bytes: got.bytes.length });
  const base = d.supabaseUrl.replace(/\/+$/, "");
  const url = `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;
  const written = await writeConsumer(d.admin, {
    mode: "update",
    id: consumerId,
    patch: { avatar_url: url },
    match: { avatar_url: before, use_instagram_photo: true },
  });
  if (!written.ok || written.count !== 1) {
    const rm = await storage.remove([path]);
    if (rm.error) console.error("ig_photo_copy_failed", JSON.stringify({ reason: "cleanup", consumer_id: consumerId, orphan_path: path }));
    return fail(written.ok ? "race_lost" : "upload");
  }
  try {
    await (d.saveSizes ?? savePhotoSizes)(d.admin, d.supabaseUrl, AVATAR_BUCKET, path);
  } catch {
    fail("sizes");
  }
  const old = before && isInstagramCopy(before, consumerId, d.supabaseUrl, avatarKey) ? avatarObjectPath(before, d.supabaseUrl) : null;
  if (old) {
    const rm = await storage.remove([old, ...PHOTO_WIDTHS.map((w) => sizePath(old, w))]);
    if (rm.error) console.error("ig_photo_copy_failed", JSON.stringify({ reason: "cleanup", consumer_id: consumerId, orphan_path: old }));
  }
  console.log("ig_photo_copied", JSON.stringify({ consumer_id: consumerId, bytes: got.bytes.length }));
  return "copied";
}

/** The public profile picture of an Instagram handle, read through Apify's
 *  profile scraper (the Sync's actor, about US$0.003 a read). Only a Meta CDN
 *  https URL comes back; anything else is null. Never throws. */
export async function instagramPictureUrl(
  handle: string,
  key: string,
  run: typeof runApifyActor = runApifyActor,
): Promise<string | null> {
  const res = await run<Record<string, unknown>>(APIFY_ACTORS.instagramProfile, { usernames: [handle] }, key, 40_000);
  const item = res.items?.[0];
  if (!item) {
    console.error("ig_photo_lookup_failed", JSON.stringify({ status: res.status, reason: res.error ? "run" : "empty" }));
    return null;
  }
  for (const k of ["profilePicUrlHD", "profilePicUrl"]) {
    const v = item[k];
    if (typeof v === "string" && checkPhotoUrl(v)) return v;
  }
  console.error("ig_photo_lookup_failed", JSON.stringify({ reason: "no_picture" }));
  return null;
}
