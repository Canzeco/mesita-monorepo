// THE PLACE'S LINK PREVIEW (MESITA-4334, brought to mesita.ai by MESITA-6437).
// A shared /place/<slug> link unfurls with the place, not Mesita's generic
// card: its name as the title, one line under it, and a 1200×630 card (the
// photo across the top, a white band with the name, the line and the Mesita
// mark) at /og/place/<slug>.jpg. Pure, so the page's tags and the image say
// the same words.

import type { PlaceDetail } from "@mesita/place-profile";

/** The card's size: the standard large link preview. */
export const PLACE_PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/** "$$ · 🌮 Tacos · Tecnológico": what is known, in that order; a missing
 *  part is left out, never guessed. No Google stars (MESITA-6801). */
export function placePreviewLine(
  place: Pick<PlaceDetail, "price_level" | "families" | "zone">,
): string {
  const parts: string[] = [];
  if (place.price_level) parts.push("$".repeat(place.price_level));
  const family = place.families[0];
  if (family) parts.push(`${family.emoji} ${family.label}`);
  if (place.zone?.trim()) parts.push(place.zone.trim());
  return parts.join(" · ");
}

/** Where the card image lives: a .jpg path outside /place, so the GUEST_WEB
 *  switch never gates it and a crawler always reaches it. */
export function placePreviewImagePath(slugOrId: string): string {
  return `/og/place/${encodeURIComponent(slugOrId)}.jpg`;
}
