"use client";

// The card's three fact lines, imported from the old guest web (MESITA-6436);
// the phone's place-card.tsx prints the same ones.

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { cardFacts } from "./place-card";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";

/** $ to $$$$ from a price range's low end ("MX$200–300" → $$), on the
 *  place screen's level ranges (place-price.ts LEVEL_RANGES). */
export function priceSymbolsFromRange(
  range: string | null | undefined,
): string | null {
  const low = Number(range?.match(/[\d.,]+/)?.[0]?.replace(/,/g, ""));
  if (!Number.isFinite(low) || low <= 0) return null;
  const level = low < 200 ? 1 : low < 300 ? 2 : low < 500 ? 3 : 4;
  return "$".repeat(level);
}

/** The third line after Open or Closed. A close that is tomorrow drops the
 *  clock ("Open tomorrow") so the row does not truncate. Open keeps the
 *  hour. Closed later today keeps the hour. */
function hoursTail(open: boolean, when: string | null | undefined): string | null {
  const label = when?.trim();
  if (!label) return null;
  if (!open && /^tomorrow\b/i.test(label)) return "Open tomorrow";
  return open ? `until ${label}` : `opens ${label}`;
}

/**
 * THE ROUND 4 FACT LINES (MESITA-6571, the R4Search board), one formatter
 * for every board row: Search's list rows (Home's wide card splits the same
 * parts in two lines since MESITA-6611, PlaceGridFacts). Line two is grey words joined by " · ", each only when the place
 * has it:
 *
 *   Taco restaurant · $ · 2.3 km
 *
 * No Google stars (MESITA-6801). Line three is Open (`text-fact-open`) or Closed (`text-fact-closed`) and
 * the hour from `hoursTail`; null when the hours are unknown. Open and Closed
 * stay English, as the card's (landing-polish.md).
 */
export type PlaceOpenFact = { open: boolean; tail: string | null };

export function placeFactLine(place: Place): string | null {
  const facts = cardFacts(place);
  const price = facts.price ?? priceSymbolsFromRange(place.price_range);
  const parts = [facts.kind, price, facts.distance].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function placeOpenFact(place: Place): PlaceOpenFact | null {
  const facts = cardFacts(place);
  if (facts.open === null) return null;
  const overview = enrichPlaceOverview(place);
  return {
    open: facts.open,
    tail: hoursTail(facts.open, facts.open ? overview.closes_at : overview.opens_at),
  };
}

/** Line three of a board row: Open green or Closed red, then the hour. */
export function PlaceOpenLine({ place, className }: { place: Place; className?: string }) {
  const fact = placeOpenFact(place);
  if (!fact) return null;
  return (
    <span className={cn("block truncate", className)} data-row-open>
      <span className={cn("font-semibold", fact.open ? "text-fact-open" : "text-fact-closed")}>
        {fact.open ? "Open" : "Closed"}
      </span>
      {fact.tail ? <span> · {fact.tail}</span> : null}
    </span>
  );
}
