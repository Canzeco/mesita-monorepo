// The places where a guest may buy credits in the browser (MESITA-8077, MESITA-8078).
//
// THE one reader of public.app_config.web_places. The web app it was for is
// gone (MESITA-8195), so no page asks. A place is on only when BOTH hold: the
// flag place_web_buy is on (the kill switch for every place) and the place's
// id is in the list. A missing row, a list that is not an array, an id that is
// not in it and a failed read all read as off: buying on the web never opens at
// a place by accident. Nothing is cached, so a changed list reads at the next
// request. The list changes only by a migration (docs/vouchers/buy-on-the-web.md).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagsFrom } from "./flags.ts";

/** Whether credits are sold in the browser at this place, from the stored row. */
export function webBuyOnFrom(row: unknown, placeId: string): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const { feature_flags, web_places } = row as Record<string, unknown>;
  if (!flagsFrom(feature_flags).place_web_buy) return false;
  if (!Array.isArray(web_places)) return false;
  const id = placeId.toLowerCase();
  return web_places.some((p) => typeof p === "string" && p.toLowerCase() === id);
}

/** Whether credits are sold in the browser at this place, read now (MESITA-8078). */
export async function webBuyOn(admin: SupabaseClient, placeId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("app_config")
    .select("feature_flags, web_places")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    console.error("[web-places] read failed; buying on the web reads as off:", error.message);
    return false;
  }
  return webBuyOnFrom(data, placeId);
}
