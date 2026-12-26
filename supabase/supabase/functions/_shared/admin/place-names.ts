// The two side reads the admin money lists share (MESITA-5652, MESITA-7837):
// place names and bonus times. Neither ever fails its page: a failure is
// logged under the calling function's name (`tag`) and what was read so far
// is returned.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAllCapped } from "./read-capped.ts";
import { errorMessage } from "../core/errors.ts";
import { readPlaces } from "../places/place-read.ts";
import { chunked } from "../core/postgrest.ts";

/** Ids per side read (MESITA-5652): an `in` list rides in the URL, and 500
 *  uuids is a request that can be refused for its length. */
export const SIDE_CHUNK = 100;

/** `tag` is the Edge Function's name, so the line names the page that failed. */
export function sideReadFailed(tag: string, where: string, err: unknown): void {
  console.error(`[${tag}] side read failed`, JSON.stringify({ where, error: errorMessage(err) }));
}

/** A side read (MESITA-5652): a failure is logged and the names read so far
 *  are returned; a place without one shows its id. */
export async function readPlaceNames(admin: SupabaseClient, tag: string, placeIds: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    for (const chunk of chunked([...new Set(placeIds)], SIDE_CHUNK)) {
      const { data, error } = await readPlaces(admin, "id, name").in("id", chunk);
      if (error) throw new Error(`places_read: ${error.message}`);
      for (const row of (data ?? []) as { id: string; name: string | null }[]) names.set(row.id, row.name ?? row.id);
    }
  } catch (err) {
    sideReadFailed(tag, "place_names", err);
  }
  return names;
}

/** When each purchase's bonus lands: its bonus entry's `available_at`, the
 *  same line the wallet read gives the catalog (wallet.ts ticketStatusesOf).
 *  A purchase with no bonus entry is not in the map. A side read
 *  (MESITA-5652): a failure is logged and the times read so far are returned,
 *  so a dispute row falls back to the status it has without the bonus time. */
export async function readBonusTimes(admin: SupabaseClient, tag: string, purchaseIds: readonly string[]): Promise<Map<string, string>> {
  const times = new Map<string, string>();
  try {
    for (const chunk of chunked([...new Set(purchaseIds)], SIDE_CHUNK)) {
      const { rows } = await readAllCapped<{ purchase_id: string | null; available_at: string | null }>(tag, "bonus_times", (a, b) =>
        admin.from("wallet_entries").select("purchase_id, available_at").eq("kind", "bonus").gt("amount_cents", 0).in("purchase_id", chunk)
          .order("id", { ascending: true }).range(a, b));
      for (const row of rows) {
        if (row.purchase_id && row.available_at) times.set(row.purchase_id, row.available_at);
      }
    }
  } catch (err) {
    sideReadFailed(tag, "bonus_times", err);
  }
  return times;
}
