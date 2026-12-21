"use client";

import { isPremierPlace, SizedImage } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { PremierAdBeacon } from "@/components/guest/home/PremierAdBeacon";
import { SeenBeacon } from "@/components/guest/home/SeenBeacon";
import { Skeleton } from "@/components/guest/home/Skeleton";
import { PremierPill } from "@/components/guest/home/offer-button";
import { PlaceOpenLine } from "@/components/guest/home/place-facts";
import {
  ROW_INFO,
  ROW_PHOTO,
} from "@/components/guest/home/place-grid-classes";
import { searchFactLine } from "./SearchListRow";
import { SearchRowButtons, SearchRowButtonsSkeleton } from "./SearchRowButtons";

// THE MAP CARD (imported from the old guest web's SearchRailCard.tsx,
// f89818baa^; MESITA-6438): photo 5, info 8 (Pato, MESITA-5175), Home's card
// boxes on a 5fr · 8fr grid, touching:
//
//   ┌───────┐┌──────────────────────┐
//   │[Promo]││ Name                 │
//   │ photo ││ Kind · $$            │  ← no distance (6609), no stars (6801)
//   │       ││ Open · until 03:30   │
//   │       ││ [Reserve ][Discounts] │  ← red, green; grey when not offered
//   └───────┘└──────────────────────┘
//
// THE APP'S PLACE ITEM (MESITA-6609, Pato 2026-12-10; it reverses
// MESITA-6571's "no buttons in a Search row"): the list rows beside the map
// wear the same buttons (SearchRowButtons; MESITA-6706: Reserve · Discounts
// only, no Like or Share). A place that takes no
// reservations or sells no credits shows that cell grey, never hidden.
//
// EVERY MAP CARD ONE HEIGHT (Pato, MESITA-6319), so the rail never jumps:
// 1 + 8 + 22 + 2 + 40 + 8 + 32 + 8 + 32 + 8 + 1 = 162, held at 164px (as
// before MESITA-6571). Buttons are 32 tall (Home's).
//
// Reserve and Discounts open the app modal naming the place.

/** Every map card's height, in px (MESITA-6319; 164 again with the four
 *  buttons, MESITA-6609). */
const MAP_CARD_MIN_H = "min-h-[164px]";

/** Photo 5, info 8. */
const RAIL_PAIR = "grid grid-cols-[5fr_8fr]";

/** The card on the map: the 5 · 8 pair with the rail's soft shadow. */
const RAIL_CARD = cn(
  RAIL_PAIR,
  MAP_CARD_MIN_H,
  "shadow-ds-card relative isolate w-full rounded-(--ds-radius-md)",
);

/** RailCard while the catalog loads (Pato, MESITA-2701): the same pair, the
 *  photo, three text bars and the two button rows, a card's height. */
export function RailCardSkeleton() {
  return (
    <div aria-hidden className={RAIL_CARD}>
      <Skeleton className="h-full w-full rounded-none rounded-l-(--ds-radius-md)" />
      <div className={ROW_INFO}>
        <div className="flex flex-col gap-0.5">
          <div className="flex h-[1.375rem] items-center">
            <Skeleton className="h-4 w-3/4" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-1/2" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        </div>
        <SearchRowButtonsSkeleton className="mt-auto" />
      </div>
    </div>
  );
}

// ONE TAP OPENS the place (Pato, MESITA-2824); the ring marks the pin the rail
// is on. The buttons are siblings of that tap target,
// so they never open the place.
export function RailCard({
  place,
  selected,
  onOpen,
}: {
  place: Place;
  selected: boolean;
  onOpen: () => void;
}) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const facts = searchFactLine(place);
  // An ad slot (MESITA-4454): consumer-places-list marks it `ad: true`.
  const ad = place.ad === true;
  const focus =
    "focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-inset";
  const tap = () => {
    if (ad) notePremierAd(place.id, "tap");
  };

  return (
    <div
      className={cn(RAIL_CARD, selected && "ring-foreground/40 ring-2")}
      data-rail-card
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      <SeenBeacon placeId={place.id} source="search" />
      <button
        type="button"
        onPointerDown={tap}
        onClick={onOpen}
        aria-label={place.name}
        className={cn(ROW_PHOTO, "block text-left", focus)}
      >
        {photo ? (
          <SizedImage
            src={photo}
            size="card"
            alt=""
            fill
            sizes="(max-width: 768px) 40vw, 200px"
            className="border-0 object-cover outline-none"
          />
        ) : (
          <span
            className="text-muted-foreground absolute inset-0 flex items-center justify-center"
            data-placeholder={placeholder.kind}
            aria-hidden
          >
            {placeholder.kind === "emoji" ? (
              <span className="text-[44px] leading-none select-none">
                {placeholder.emoji}
              </span>
            ) : (
              <span className="text-[28px]/[34px] font-bold tracking-tight">
                {placeholder.text}
              </span>
            )}
          </span>
        )}
        {isPremierPlace(place) ? <PremierPill /> : null}
      </button>

      <div className={ROW_INFO}>
        <button
          type="button"
          onPointerDown={tap}
          onClick={onOpen}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 rounded-(--ds-radius-sm) text-left after:absolute after:inset-0 after:rounded-r-(--ds-radius-md) after:content-['']",
            focus,
          )}
        >
          <p className="text-foreground line-clamp-1 text-base leading-snug font-semibold tracking-tight">
            {place.name}
          </p>
          {facts ? (
            <span
              className="text-muted-foreground block truncate text-[15px] leading-5"
              data-row-facts
            >
              {facts}
            </span>
          ) : null}
          <PlaceOpenLine
            place={place}
            className="text-foreground text-[15px] leading-5"
          />
        </button>
        {/* Taps between the buttons fall through to the name's stretched
            button; only the buttons catch them. */}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          <div className="pointer-events-auto">
            <SearchRowButtons place={place} />
          </div>
        </div>
      </div>
    </div>
  );
}
