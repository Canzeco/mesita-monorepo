// The AdminPlace read-back the place-state doors end on, so the console
// reconciles from one call: archiving (place-archive.ts, admin-place-delete)
// and listing (place-listed-handler.ts, admin-place-listed-set and
// business-place-listed-set). One readPlaces row (place-read.ts, the five
// place tables) in PLACE_PROFILE_COLUMNS; a read error is the 500
// `place_read: …` every one of those doors answered inline before
// MESITA-2982.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { PLACE_PROFILE_COLUMNS } from "./place-columns.ts";
import { readPlaces } from "./place-read.ts";

export async function readAdminPlace(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ ok: true; place: unknown } | { ok: false; response: Response }> {
  const { data: place, error } = await readPlaces(admin, PLACE_PROFILE_COLUMNS)
    .eq("id", placeId)
    .single();
  if (error) {
    return {
      ok: false,
      response: json({ ok: false, error: `place_read: ${error.message}` }, 500),
    };
  }
  return { ok: true, place };
}
