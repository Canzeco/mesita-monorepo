// THE PLACE'S LINK PREVIEW (MESITA-4334, brought to mesita.ai by MESITA-6437).
// A shared /place/<slug> link unfurls with the place, not Mesita's generic
// card: its name as the title, one line under it, and a 1200×630 card (the
// photo across the top, a white band with the name, the line and the Mesita
// mark) at /og/place/<slug>.jpg. Pure, so the page's tags and the image say
// the same words.

import type { PlaceDetail } from "@mesita/place-profile";

/** The card's size: the standard large link preview. */
export const PLACE_PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/** 8600 → "8.6K", 12000 → "12K", 1200000 → "1.2M" (the old web's utils). */
export function formatCompactCount(n: number): string {
  const trim = (v: string) => v.replace(/\.0$/, "");
  if (n >= 1_000_000) return `${trim((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1_000) {
    const k = trim((n / 1_000).toFixed(n >= 10_000 ? 0 : 1));
    return Number(k) >= 1000 ? "1M" : `${k}K`;
  }
  return n.toString();
}

/** "★ 4.7 (8.6K) · $$ · 🌮 Tacos · Tecnológico": what is known, in that
 *  order; a missing part is left out, never guessed. */
export function placePreviewLine(
  place: Pick<PlaceDetail, "google" | "price_level" | "families" | "zone">,
): string {
  const parts: string[] = [];
  const { rating, count } = place.google;
  if (rating != null) {
    parts.push(`★ ${rating.toFixed(1)}${count ? ` (${formatCompactCount(count)})` : ""}`);
  }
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
