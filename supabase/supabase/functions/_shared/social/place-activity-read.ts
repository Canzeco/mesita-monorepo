// The two reads every Social Edge Function shares (MESITA-3042 split the
// first two out of consumer-activity-list): the place cards behind a list of
// activity rows and whether the viewer sees other members at all.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PLACE_CARD_COLUMNS } from "../places/place-columns.ts";
import { type PlaceCategoryRow, withFamilyKeysList } from "../places/place-family-keys.ts";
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
 *  (socialBlocked, MESITA-4854), else every Public one. An unreadable row is an error, never a guess. */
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
