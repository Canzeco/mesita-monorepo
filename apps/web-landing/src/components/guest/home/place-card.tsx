"use client";

import type { Place } from "@/lib/api/places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { formatPlacePriceLevelSymbols } from "@mesita/place-profile/lib/place-price";
import { formatCompactCount, formatKm } from "@/lib/utils";

// Imported from the old guest web's consumer/place-card.tsx for Home on
// mesita.ai (MESITA-6436).
//
// THE PREVIEW CARD'S ROWS AND BUTTONS, ONE SOURCE (MESITA-2668): the Home
// tile and the Search map card print the same facts the same way (Pato,
// MESITA-2651: "the preview must show the same preview information").
//
// ONE TYPE SCALE (MESITA-2645): Inter, 14px on a 20px line, every row full
// ink (MESITA-2665). MESITA-5041: the icons are ink too. Reserve and
// Discounts are the only color on a card.

function readableKind(place: Place): string | null {
  const raw = place.category_label ?? place.category;
  if (!raw || raw.trim().toLowerCase() === "undefined") return null;
  return raw;
}

export type CardFacts = {
  /** The category alone, and the $$ alone (MESITA-2673). */
  kind: string | null;
  price: string | null;
  reviews: string | null;
  /** true open, false closed, null unknown (no Open or Closed on the card). */
  open: boolean | null;
  distance: string | null;
};

export function cardFacts(place: Place): CardFacts {
  // The same real-data mapper the detail Overview reads (MESITA-2371): stars,
  // review count, price, open state — a missing cell hides.
  const o = enrichPlaceOverview(place);
  // PRICE FOR DUMMIES (Pato, MESITA-2645: "price must be price range for
  // dummies ($, $$, $$$, $$$$)"): never "MX$200–300" on a card. The place
  // screen keeps the range.
  const price = formatPlacePriceLevelSymbols(place.price_level);
  return {
    kind: readableKind(place),
    price: price || null,
    reviews:
      typeof o.google_count === "number" && o.google_count > 0
        ? formatCompactCount(o.google_count)
        : null,
    open: o.open_now ?? null,
    distance:
      typeof place.distance_km === "number" && place.distance_km > 0
        ? formatKm(place.distance_km)
        : null,
  };
}

