// A place's first photo, the picture on its Stripe Checkouts (MESITA-7563;
// the look itself is integrations/stripe/checkout-look.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "./place-read.ts";

/** A place's first photo, for its Checkout; null when it has none or the read fails. */
export async function placeCheckoutPhoto(
  admin: SupabaseClient,
  placeId: string,
): Promise<string | null> {
  try {
    const { data, error } = await readPlaces(admin, "photos").eq("id", placeId).maybeSingle();
    // A failed read only costs the picture: Mesita's icon stands in.
    if (error) {
      console.error(`[checkout-look] place photo: ${error.message}`);
      return null;
    }
    const photos = (data as { photos?: unknown } | null)?.photos;
    return Array.isArray(photos) && typeof photos[0] === "string" ? photos[0] : null;
  } catch {
    return null;
  }
}
