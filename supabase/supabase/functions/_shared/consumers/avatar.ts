// A guest's profile photo in the consumer-avatars bucket: the bucket's name
// and the two rules about an object's name there.

export const AVATAR_BUCKET = "consumer-avatars";

function decodedLower(s: string): string {
  try {
    return decodeURIComponent(s).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/** A name no guest may save. `instagram-…` was Mesita's own copy of an
 *  Instagram photo (MESITA-5233). None is made since MESITA-8233, but one
 *  already on a profile stays, and the bucket's insert policy still refuses
 *  the name to guests. */
export function isReservedAvatarName(objectName: string): boolean {
  const last = decodedLower(objectName).split("/").pop() ?? "";
  return last.startsWith("instagram-");
}

/** The object path inside the bucket for one of our avatar URLs, else null. */
export function avatarObjectPath(url: string, supabaseUrl: string): string | null {
  const base = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/`;
  return url.startsWith(base) ? url.slice(base.length) : null;
}
