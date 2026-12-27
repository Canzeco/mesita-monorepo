// The places where the one-place web app is switched on (MESITA-8077).
//
// THE one reader of public.app_config.web_places. rewards.mesita.ai shows a
// guest's credits and Pay Bill at a place only when BOTH hold: the flag
// place_web_pay is on (the kill switch for every place) and the place's id
// is in the list. A missing row, a list that is not an array, an id that is
// not in it and a failed read all read as off: the web app never opens at a
// place by accident. Nothing is cached, so a changed list reads at the next
// request. The list changes only by a migration (docs/rewards/pay-page.md).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagsFrom } from "./flags.ts";

/** Whether the web app shows Pay Bill at this place, from the stored row. */
export function webPayOnFrom(row: unknown, placeId: string): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const { feature_flags, web_places } = row as Record<string, unknown>;
  if (!flagsFrom(feature_flags).place_web_pay) return false;
  if (!Array.isArray(web_places)) return false;
  const id = placeId.toLowerCase();
  return web_places.some((p) => typeof p === "string" && p.toLowerCase() === id);
}

/** Whether the web app shows Pay Bill at this place, read now. */
export async function webPayOn(admin: SupabaseClient, placeId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("app_config")
    .select("feature_flags, web_places")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    console.error("[web-places] read failed; the web app reads as off:", error.message);
    return false;
  }
  return webPayOnFrom(data, placeId);
}
