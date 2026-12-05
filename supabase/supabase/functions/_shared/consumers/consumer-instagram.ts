// A guest's Instagram lives in its own 1:1 table, `consumer_instagram`
// (MESITA-5507); no row = no Instagram. The consumer door (consumer-doc.ts)
// still takes and returns these fields as if they were consumer columns, so
// its callers did not change: this file splits a patch between the two
// tables and folds a select across them.

/** The nine columns that moved off `consumers`. */
export const INSTAGRAM_KEYS = [
  "instagram_handle",
  "instagram_handle_shown",
  "instagram_followers_count",
  "instagram_followers_emulated",
  "instagram_verified_at",
  "instagram_proved_at",
  "instagram_synced_at",
  "use_instagram_photo",
  "instagram_photo_asked_at",
] as const;

export type InstagramKey = typeof INSTAGRAM_KEYS[number];

const KEYS: ReadonlySet<string> = new Set(INSTAGRAM_KEYS);

export function isInstagramKey(key: string): key is InstagramKey {
  return KEYS.has(key);
}

/** What a guest with no row reads as: no handle, no yes. */
const NO_ROW: Record<InstagramKey, null | boolean> = {
  instagram_handle: null,
  instagram_handle_shown: null,
  instagram_followers_count: null,
  instagram_followers_emulated: null,
  instagram_verified_at: null,
  instagram_proved_at: null,
  instagram_synced_at: null,
  use_instagram_photo: false,
  instagram_photo_asked_at: null,
};

/** A follower count and the time it was read (MESITA-5589). Both set or both
 *  null: the count is optional in Genesis, and null means unknown (the likes
 *  ranking reads its configured default). */
export type FollowerRead =
  | { instagram_followers_count: number; instagram_synced_at: string }
  | { instagram_followers_count: null; instagram_synced_at: null };

/** The pair to write: a known count with its read time, else both null. Pure. */
export function followerRead(count: number | null, readAt: Date = new Date()): FollowerRead {
  return count === null
    ? { instagram_followers_count: null, instagram_synced_at: null }
    : { instagram_followers_count: count, instagram_synced_at: readAt.toISOString() };
}

/** Why a patch breaks the pair, or null: it names both or neither, and both
 *  are null or both set (the DB CHECK consumer_instagram_follower_stamp_check). Pure. */
export function followerReadError(patch: Record<string, unknown>): string | null {
  const hasCount = "instagram_followers_count" in patch;
  const hasTime = "instagram_synced_at" in patch;
  if (!hasCount && !hasTime) return null;
  if (hasCount !== hasTime) {
    return "instagram_followers_count and instagram_synced_at are written together";
  }
  if ((patch.instagram_followers_count === null) !== (patch.instagram_synced_at === null)) {
    return "instagram_followers_count and instagram_synced_at are both set or both null";
  }
  return null;
}

/** A patch cut in two: the `consumers` columns and the Instagram ones. Pure. */
export function splitPatch<T extends Record<string, unknown>>(
  patch: T,
): { consumer: Record<string, unknown>; instagram: Record<string, unknown> } {
  const consumer: Record<string, unknown> = {};
  const instagram: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) (isInstagramKey(k) ? instagram : consumer)[k] = v;
  return { consumer, instagram };
}

/** A `consumers` select list with its Instagram columns moved into the 1:1
 *  embed: "id, instagram_handle" → "id, consumer_instagram(instagram_handle)".
 *  Only plain comma-separated column names. Pure. */
export function consumerSelect(cols: string): string {
  const all = cols.split(",").map((c) => c.trim()).filter(Boolean);
  const ig = all.filter(isInstagramKey);
  if (ig.length === 0) return all.join(", ");
  const rest = all.filter((c) => !isInstagramKey(c));
  return [...rest, `consumer_instagram(${ig.join(", ")})`].join(", ");
}

/** A row read with consumerSelect, the embed folded back into it; a guest
 *  with no Instagram row reads as NO_ROW for the columns asked. Pure. */
export function foldInstagram<T extends Record<string, unknown> | null>(row: T, cols: string): T {
  if (!row) return row;
  const asked = cols.split(",").map((c) => c.trim()).filter(isInstagramKey);
  if (asked.length === 0) return row;
  const { consumer_instagram: embed, ...rest } = row as Record<string, unknown>;
  const ig = (Array.isArray(embed) ? embed[0] : embed) as Record<string, unknown> | null | undefined;
  const out: Record<string, unknown> = { ...rest };
  for (const k of asked) out[k] = ig && k in ig ? ig[k] : NO_ROW[k];
  return out as T;
}
