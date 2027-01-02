// What Mesita still does with a guest's stored Instagram: erase it when the
// account closes (tombstoneDeletedConsumer). Nothing collects, shows or reads
// it since MESITA-8233 (Pato, 2027-01-02: "REMOVE INSTAGRAM FOR GUESTS.").
//
// It lives in its own 1:1 table, `consumer_instagram` (MESITA-5507); no row =
// no Instagram. The consumer door (writeConsumer) takes these five fields as
// if they were consumer columns and splits the patch between the two tables.

const INSTAGRAM_KEYS: ReadonlySet<string> = new Set([
  "instagram_handle",
  "instagram_handle_shown",
  "instagram_followers_count",
  "instagram_verified_at",
  "instagram_synced_at",
]);

/** Everything a closed account's handle leaves. The count and its read time go
 *  together (the DB CHECK consumer_instagram_follower_stamp_check). */
export const INSTAGRAM_ERASED = {
  instagram_handle: null,
  instagram_followers_count: null,
  instagram_synced_at: null,
  instagram_verified_at: null,
  instagram_handle_shown: null,
} as const;

/** A patch cut in two: the `consumers` columns and the Instagram ones. Pure. */
export function splitPatch<T extends Record<string, unknown>>(
  patch: T,
): { consumer: Record<string, unknown>; instagram: Record<string, unknown> } {
  const consumer: Record<string, unknown> = {};
  const instagram: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) (INSTAGRAM_KEYS.has(k) ? instagram : consumer)[k] = v;
  return { consumer, instagram };
}
