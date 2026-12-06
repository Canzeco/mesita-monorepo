// Consumer profile photo upload helpers (MESITA-953).
//
// Flow: validate → shrink to a 512px square JPEG (MESITA-2936/2938) → Storage
// upload to consumer-avatars → return public URL → caller patches
// consumers.avatar_url via consumer-profile-update.
// Bucket + EF both reject anything outside JPG/PNG/WEBP ≤ 2 MB; that cap now
// applies to the shrunk file, so the picked photo may be larger.

import type { SupabaseClient } from "@supabase/supabase-js";

import { resizeImageFile } from "@/lib/image-resize";

const AVATAR_BUCKET = "consumer-avatars";
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
/** What the picker accepts before shrinking; big enough for any phone photo. */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const AVATAR_EDGE = 512;

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const ALLOWED_AVATAR_ACCEPT = Array.from(ALLOWED_AVATAR_MIME_TYPES).join(
  ",",
);

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extForMime(mime: string): string | null {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

/** Why a file is refused, as its catalog key under `me.photo` and the
 *  values its sentence names (MESITA-5819), or null when it is allowed. */
export function validateAvatarFile(
  file: File,
): { key: "type" | "tooLarge" | "empty"; values: { size?: string; max?: string } } | null {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    return { key: "type", values: {} };
  }
  if (file.size > MAX_SOURCE_BYTES) {
    return {
      key: "tooLarge",
      values: { size: formatBytes(file.size), max: formatBytes(MAX_SOURCE_BYTES) },
    };
  }
  if (file.size <= 0) {
    return { key: "empty", values: {} };
  }
  return null;
}

/** Upload a validated avatar and return its public URL. `folder` is the
 *  member's avatar_key from their profile (MESITA-6174), so the shared URL
 *  never names their user id; the user id still works for a profile that
 *  carries no key. */
export async function uploadConsumerAvatar(
  client: SupabaseClient,
  folder: string,
  file: File,
): Promise<string> {
  // useAvatarUpload refuses these first, in the guest's language; this is
  // the last guard.
  const validationError = validateAvatarFile(file);
  if (validationError) throw new Error(`invalid photo: ${validationError.key}`);

  const shrunk = await resizeImageFile(file, {
    maxEdge: AVATAR_EDGE,
    square: true,
  });
  if (shrunk.size > MAX_AVATAR_BYTES) {
    throw new Error(
      `Photo is too large (${formatBytes(shrunk.size)}). Max ${formatBytes(MAX_AVATAR_BYTES)}.`,
    );
  }

  const ext = extForMime(shrunk.type) ?? "jpg";
  const path = `${folder}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await client.storage
    .from(AVATAR_BUCKET)
    .upload(path, shrunk, {
      upsert: false,
      contentType: shrunk.type,
      cacheControl: "31536000",
    });
  if (uploadError) {
    throw new Error(`Couldn't upload photo: ${uploadError.message}`);
  }

  const { data } = client.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) {
    throw new Error("Couldn't resolve the uploaded photo URL.");
  }
  return data.publicUrl;
}
