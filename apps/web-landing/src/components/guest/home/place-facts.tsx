"use client";

// The card's three fact lines, imported from the old guest web (MESITA-6436);
// the phone's place-card.tsx prints the same ones.

import { Clock, Navigation, Star } from "lucide-react";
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
 *   Taco restaurant · $ · ★ 4.7 (8.9K) · 2.3 km
 *
 * Line three is Open (`text-fact-open`) or Closed (`text-fact-closed`) and
 * the hour from `hoursTail`; null when the hours are unknown. Open and Closed
 * stay English, as the card's (landing-polish.md).
 */
export type PlaceOpenFact = { open: boolean; tail: string | null };

export function placeFactLine(place: Place): string | null {
  const facts = cardFacts(place);
  const price = facts.price ?? priceSymbolsFromRange(place.price_range);
  const stars = facts.rating
    ? `★ ${facts.rating}${facts.reviews ? ` (${facts.reviews})` : ""}`
    : null;
  const parts = [facts.kind, price, stars, facts.distance].filter(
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

/**
 * HOME'S WIDE CARD FACTS (MESITA-6611's canvas): three grey 14px lines, no
 * icons, each one line with an ellipsis, each only when the place has it:
 *
 *   $ · Taco restaurant
 *   2.3 km · ★ 4.7 (8.9K)
 *   Open · until 03:30
 *
 * The parts are the board formatter's (cardFacts, PlaceOpenLine). A place
 * with none draws nothing.
 */
export function placeGridLines(place: Place): { kind: string | null; where: string | null } {
  const facts = cardFacts(place);
  const price = facts.price ?? priceSymbolsFromRange(place.price_range);
  const stars = facts.rating ? `★ ${facts.rating}${facts.reviews ? ` (${facts.reviews})` : ""}` : null;
  const join = (parts: (string | null | undefined)[]) => {
    const kept = parts.filter((part): part is string => Boolean(part));
    return kept.length > 0 ? kept.join(" · ") : null;
  };
  return { kind: join([price, facts.kind]), where: join([facts.distance, stars]) };
}

export function PlaceGridFacts({ place }: { place: Place }) {
  const { kind, where } = placeGridLines(place);
  const open = placeOpenFact(place);
  if (!kind && !where && !open) return null;
  return (
    <div className="flex min-w-0 flex-col text-sm leading-[1.45] text-[#5d5d5d]" data-row-facts>
      {kind ? (
        <span className="block truncate" data-row-kind>
          {kind}
        </span>
      ) : null}
      {where ? (
        <span className="block truncate" data-row-where>
          {where}
        </span>
      ) : null}
      <PlaceOpenLine place={place} />
    </div>
  );
}

/**
 * THREE BLACK LINES under the name (Pato, 2026-11-27, MESITA-5041):
 *
 *   $ · Taco Restaurant
 *   ➤ 0.3 km · ★ 4.4 (3.9K)
 *   Open · until 05:00
 *   Closed · Open tomorrow
 *
 * The neighborhood is gone. Every word and icon is ink, and every black
 * word but the name is this one 14px regular face (MESITA-5042), Save and
 * Share included. Reserve and Discounts stay their own buttons.
 *
 * `compact`: Search's map card (Pato, 2026-11-29, MESITA-5175: "make this
 * box smaller"). TWO lines: the kind, then distance · stars · Open or
 * Closed, with no review count and no hour, so the card is a line shorter.
 */
export function PlaceFactsLines({ place, compact = false }: { place: Place; compact?: boolean }) {
  const facts = cardFacts(place);
  const overview = enrichPlaceOverview(place);
  const price = facts.price ?? priceSymbolsFromRange(place.price_range);
  const icon = "h-3.5 w-3.5 shrink-0";
  const line = "flex min-w-0 items-center gap-1 truncate";
  const tail =
    facts.open === null
      ? null
      : hoursTail(facts.open, facts.open ? overview.closes_at : overview.opens_at);
  return (
    <div className="text-foreground flex min-w-0 flex-col gap-0.5 text-sm leading-5" data-row-facts>
      {price || facts.kind ? (
        <p className={line} data-row-kind>
          {price ? <span className="shrink-0">{price}</span> : null}
          {price && facts.kind ? <span>·</span> : null}
          {facts.kind ? <span className="truncate">{facts.kind}</span> : null}
        </p>
      ) : null}
      {facts.rating || facts.distance || (compact && facts.open !== null) ? (
        <p className={line} data-row-stars>
          {/* DISTANCE FIRST (Pato, 2026-11-29, MESITA-5164: "put distance
              before stars"). */}
          {facts.distance ? (
            <span className="inline-flex shrink-0 items-center gap-0.5">
              <Navigation className={cn(icon, "fill-foreground")} aria-hidden />
              {facts.distance}
            </span>
          ) : null}
          {facts.rating && facts.distance ? <span>·</span> : null}
          {facts.rating ? (
            <span className={cn("flex items-center gap-0.5", compact ? "shrink-0" : "min-w-0 truncate")}>
              <Star className={cn(icon, "fill-foreground")} aria-hidden />
              {facts.rating}
              {facts.reviews && !compact ? <span>({facts.reviews})</span> : null}
            </span>
          ) : null}
          {compact && facts.open !== null ? (
            <>
              {facts.rating || facts.distance ? <span>·</span> : null}
              <span className="shrink-0" data-row-open>{facts.open ? "Open" : "Closed"}</span>
            </>
          ) : null}
        </p>
      ) : null}
      {facts.open !== null && !compact ? (
        <p className={line} data-row-open>
          <Clock className={icon} strokeWidth={2} aria-hidden />
          <span className="shrink-0">{facts.open ? "Open" : "Closed"}</span>
          {tail ? <span className="truncate">· {tail}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
