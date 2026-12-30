// The places where the one-place web app is switched on (MESITA-8077).
//
// THE one reader of public.app_config.web_places. The app itself is gone
// (MESITA-8195), so no page asks. A place is on only when BOTH hold: the flag
// place_web_pay is on (the kill switch for every place) and the place's id
// is in the list. Buying credits there (MESITA-8078) reads the same list
// under its own flag, place_web_buy, so either can be stopped alone. A missing row, a list that is not an array, an id that is
// not in it and a failed read all read as off: the web app never opens at a
// place by accident. Nothing is cached, so a changed list reads at the next
// request. The list changes only by a migration (docs/vouchers/buy-on-the-web.md).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagsFrom } from "./flags.ts";

type WebFlag = "place_web_pay" | "place_web_buy";

function listedFrom(row: unknown, placeId: string, flag: WebFlag): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const { feature_flags, web_places } = row as Record<string, unknown>;
  if (!flagsFrom(feature_flags)[flag]) return false;
  if (!Array.isArray(web_places)) return false;
  const id = placeId.toLowerCase();
  return web_places.some((p) => typeof p === "string" && p.toLowerCase() === id);
}

/** Whether the web app shows Pay Bill at this place, from the stored row. */
export function webPayOnFrom(row: unknown, placeId: string): boolean {
  return listedFrom(row, placeId, "place_web_pay");
}

/** Whether the web app sells credits at this place, from the stored row. */
export function webBuyOnFrom(row: unknown, placeId: string): boolean {
  return listedFrom(row, placeId, "place_web_buy");
}

/** Whether the web app shows Pay Bill at this place, read now. */
export function webPayOn(admin: SupabaseClient, placeId: string): Promise<boolean> {
  return readOn(admin, placeId, "place_web_pay");
}

/** Whether the web app sells credits at this place, read now (MESITA-8078). */
export function webBuyOn(admin: SupabaseClient, placeId: string): Promise<boolean> {
  return readOn(admin, placeId, "place_web_buy");
}

async function readOn(admin: SupabaseClient, placeId: string, flag: WebFlag): Promise<boolean> {
  const { data, error } = await admin
    .from("app_config")
    .select("feature_flags, web_places")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    console.error("[web-places] read failed; the web app reads as off:", error.message);
    return false;
  }
  return listedFrom(data, placeId, flag);
}
