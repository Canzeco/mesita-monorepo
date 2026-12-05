"use client";

import { Fragment, type ReactNode } from "react";
import { Clock, Navigation, Star } from "lucide-react";
import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { cardFacts } from "@/components/consumer/place-card";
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

type Cell = { key: string; node: ReactNode };

/**
 * ONE RUN OF FACTS (Pato, MESITA-3669: "$$$$ from 1 to 4 … then the number
 * of stars … then if open or closed, don't mention the hour … then the
 * distance", "todo seguido"): `$$ · ★ 4.7 (8.6K) · Open · 0.4 km`, wrapping
 * over 2–3 lines; a missing fact drops with its dot. NO GOOGLE CATEGORY
 * (Pato, MESITA-3786: "don't show the google category, to make it look
 * cleaner"): the kind ("Taco Restaurant") and its family-word fallback are
 * gone; the rail beside the rows already says the family.
 * Places 3.0's row card and Places 4.0's rail card print it the same way
 * (MESITA-3670).
 */
export function PlaceFactsRun({
  place,
  className,
}: {
  place: Place;
  className?: string;
}) {
  const facts = cardFacts(place);
  // $ to $$$$, never the amount: price_level, else the range's low end.
  const price = facts.price ?? priceSymbolsFromRange(place.price_range);
  const icon = "inline h-3 w-3 shrink-0 align-[-2px]";
  const candidates: (Cell | false | null | undefined | "")[] = [
    price && {
      key: "price",
      node: <span>{price}</span>,
    },
    facts.rating && {
      key: "stars",
      node: (
        <span className="whitespace-nowrap">
          <Star
            className={cn(icon, "fill-foreground mr-0.5")}
            aria-hidden
          />
          {facts.rating}
          {facts.reviews ? ` (${facts.reviews})` : ""}
        </span>
      ),
    },
    facts.open !== null && {
      key: "open",
      node: (
        <span className="whitespace-nowrap">
          <Clock
            className={cn(icon, "mr-0.5")}
            strokeWidth={2}
            aria-hidden
          />
          {facts.open ? "Open" : "Closed"}
        </span>
      ),
    },
    facts.distance && {
      key: "distance",
      node: (
        <span className="whitespace-nowrap">
          <Navigation
            className={cn(icon, "fill-foreground mr-0.5")}
            aria-hidden
          />
          {facts.distance}
        </span>
      ),
    },
  ];
  const cells = candidates.filter((c): c is Cell => Boolean(c));
  if (cells.length === 0) return null;
  return (
    <p
      className={cn("text-foreground text-xs leading-5", className)}
      data-row-facts
    >
      {cells.map((c, n) => (
        <Fragment key={c.key}>
          {n > 0 ? <span className="text-muted-foreground"> · </span> : null}
          {c.node}
        </Fragment>
      ))}
    </p>
  );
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
