// Whether a guest may know a place exists (MESITA-6159): the guest writes that
// name one place (a report, a share) answer 404 for a paused, archived or
// unknown id alike, so they never reveal whether an unlisted id exists.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "./place-read.ts";
import { isPlaceListed } from "./place-state.ts";

/** True only for a place whose state is listed (isPlaceListed). A failed read
 *  is answered, never guessed. */
export async function readPlaceListed(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ ok: true; listed: boolean } | { ok: false; error: string }> {
  const { data, error } = await readPlaces(admin, "id, state").eq("id", placeId).maybeSingle();
  if (error) return { ok: false, error: `place_state: ${error.message}` };
  return { ok: true, listed: isPlaceListed((data as { state?: unknown } | null)?.state) };
}
