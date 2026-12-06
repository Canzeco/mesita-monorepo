// Blocks, both ways (MESITA-6190). social_blocks holds (consumer_id blocked
// blocked_id); a block hides each of the two from the other, so the viewer's
// reads drop a member the viewer blocked AND a member who blocked the viewer.
// A failed read is an error, never "nobody is blocked": the caller answers 500.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type BlockRow = { consumer_id: string; blocked_id: string };

/** The other side of each block that touches `viewerId`. */
export function otherSides(rows: readonly BlockRow[], viewerId: string): Set<string> {
  const out = new Set<string>();
  for (const r of rows) out.add(r.consumer_id === viewerId ? r.blocked_id : r.consumer_id);
  out.delete(viewerId);
  return out;
}

/** Every member `viewerId` blocked or was blocked by. */
export async function readBlockedMembers(
  admin: SupabaseClient,
  viewerId: string,
): Promise<{ ok: true; hidden: Set<string> } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("social_blocks")
    .select("consumer_id, blocked_id")
    .or(`consumer_id.eq.${viewerId},blocked_id.eq.${viewerId}`)
    .limit(5000);
  if (error) {
    console.error("[social-blocks] read failed", error.message);
    return { ok: false, error: "Couldn't load Social" };
  }
  return { ok: true, hidden: otherSides((data ?? []) as BlockRow[], viewerId) };
}

/** Whether a block stands between the viewer and one member, either way. */
export async function isBlockedBetween(
  admin: SupabaseClient,
  viewerId: string,
  memberId: string,
): Promise<{ ok: true; blocked: boolean } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("social_blocks")
    .select("consumer_id")
    .or(
      `and(consumer_id.eq.${viewerId},blocked_id.eq.${memberId}),and(consumer_id.eq.${memberId},blocked_id.eq.${viewerId})`,
    )
    .limit(1);
  if (error) {
    console.error("[social-blocks] pair read failed", error.message);
    return { ok: false, error: "Couldn't load Social" };
  }
  return { ok: true, blocked: (data?.length ?? 0) > 0 };
}
