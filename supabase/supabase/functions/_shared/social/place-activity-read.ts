// The three reads every Social Edge Function shares (MESITA-3042 split the
// first two out of consumer-activity-list): the place cards behind a list of
// activity rows, whether the viewer sees other members at all, and
// which members proved their Instagram (MESITA-5296).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PLACE_CARD_COLUMNS } from "../places/place-columns.ts";
import { type PlaceCategoryRow, withFamilyKeysList } from "../places/place-family-keys.ts";
import { cleanHandle } from "./place-activity.ts";
import { readSocialStanding } from "../consumers/consumer-doc.ts";
import { socialBlocked } from "./social-level.ts";
import { readPlaces } from "../places/place-read.ts";

export type Card = Record<string, unknown> & { id: string; lat?: number | null; lng?: number | null };

/** Place cards for ids, keyed by id: the service role (the cards embed
 *  EF-only tables), only the places a guest may see (MESITA-6247). */
export async function readCards(
  admin: SupabaseClient,
  ids: string[],
): Promise<{ ok: true; cards: Map<string, Card> } | { ok: false; error: string }> {
  if (ids.length === 0) return { ok: true, cards: new Map() };
  const { data, error } = await readPlaces(admin, PLACE_CARD_COLUMNS, { guestVisible: true }).in("id", ids);
  if (error) return { ok: false, error: `cards: ${error.message}` };
  const rows = withFamilyKeysList(
    (data ?? []) as unknown as Array<Card & PlaceCategoryRow>,
  ) as unknown as Card[];
  return { ok: true, cards: new Map(rows.map((r) => [r.id, r])) };
}

/** What this member may see of others: nothing while they are private
 *  (socialBlocked, MESITA-4854), else every shared handle (MESITA-4858). An unreadable row is an error, never a guess. */
export async function readViewer(
  admin: SupabaseClient,
  viewerId: string,
): Promise<{ ok: true; blocked: ReturnType<typeof socialBlocked> } | { ok: false; error: string }> {
  const res = await readSocialStanding(admin, viewerId);
  if (!res.ok) {
    console.error("viewer_standing_failed", res.error);
    return { ok: false, error: "Couldn't load Social" };
  }
  return { ok: true, blocked: socialBlocked(res.row) };
}

/** MESITA-5296: marks each row whose member proved their Instagram by DM
 *  (`consumer_instagram.instagram_proved_at`), so the handle wears Verified; every
 *  other handle is Not verified. A failed read marks none: Not verified is
 *  the safe side, and the feed still loads. */
export async function withInstagramProof<T extends { consumer_id: string | null; instagram_handle: string | null }>(
  admin: SupabaseClient,
  rows: T[],
): Promise<Array<T & { instagram_verified?: boolean }>> {
  const ids = [...new Set(rows.filter((r) => cleanHandle(r.instagram_handle) != null).map((r) => r.consumer_id))];
  if (ids.length === 0) return rows;
  const { data, error } = await admin
    .from("consumer_instagram")
    .select("id:consumer_id")
    .in("consumer_id", ids)
    .not("instagram_proved_at", "is", null);
  if (error) {
    console.error("instagram_proof_read_failed", error.message);
    return rows;
  }
  const proved = new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
  return rows.map((r) => ({ ...r, instagram_verified: r.consumer_id != null && proved.has(r.consumer_id) }));
}
