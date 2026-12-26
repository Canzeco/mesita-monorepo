// A new place stays `building` (hidden from guests) while its first build runs
// (MESITA-6926). Every way that build ends calls this: a landed commit, a
// refused commit, Render's stop, a refused start, and Create when the start
// never happened. The place then turns `active` with whatever profile it holds:
// the full build when it landed, else the door profile Create wrote first.
// A place in any other state (active, paused, archived) is left alone.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { writePlace } from "../places/place-doc.ts";
import { readPlaces } from "../places/place-read.ts";
import { isPlaceBuilding } from "../places/place-state.ts";

/** True when the place was building and is now active. Never throws. */
export async function publishBuiltPlace(admin: SupabaseClient, placeId: string): Promise<boolean> {
  try {
    const { data, error } = await readPlaces(admin, "state").eq("id", placeId).maybeSingle();
    if (error || !data || !isPlaceBuilding((data as { state?: unknown }).state)) return false;
    const written = await writePlace(admin, { mode: "update", id: placeId, patch: { state: "active" } });
    if (!written.ok) {
      console.error(`[publish] ${placeId}: not published: ${written.error}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[publish] ${placeId}: ${errorMessage(err)}`);
    return false;
  }
}
