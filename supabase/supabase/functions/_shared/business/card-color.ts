// The colour of a place's card, as its owner reads and picks it in Business ›
// Prepaid (MESITA-8097). Beside the switches (place_settings), but not one of
// them: it holds a key of CARD_COLORS and no money depends on it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type CardColor, cardColorOf } from "../places/card-colors.ts";
import { writePlaceSwitches } from "../places/place-doc.ts";

/** The place's colour; pink with none picked. Throws on a failed read. */
export async function readCardColor(admin: SupabaseClient, placeId: string): Promise<CardColor> {
  const { data, error } = await admin.from("place_settings").select("card_color").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return cardColorOf((data as { card_color?: unknown } | null)?.card_color);
}

/** The owner's pick. The caller has checked who asks; the CHECK holds the list. */
export async function saveCardColor(admin: SupabaseClient, ctx: { placeId: string; userId: string }, color: CardColor): Promise<{ error: { message: string } | null }> {
  return await writePlaceSwitches(admin, ctx.placeId, { card_color: color, updated_at: new Date().toISOString(), updated_by: ctx.userId });
}
