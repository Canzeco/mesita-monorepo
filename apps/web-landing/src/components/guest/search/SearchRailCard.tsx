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
import { cardFacts } from "@/components/guest/home/place-card";
import {
  NetworkCounts,
  PlaceOpenLine,
  PriceSigns,
} from "@/components/guest/home/place-facts";
import {
  ROW_INFO,
  ROW_PHOTO,
} from "@/components/guest/home/place-grid-classes";
import { SearchRowButtons, SearchRowButtonsSkeleton } from "./SearchRowButtons";

// THE MAP CARD (imported from the old guest web's SearchRailCard.tsx,
// f89818baa^; MESITA-6438): photo 5, info 8 (Pato, MESITA-5175) on a
// 5fr · 8fr grid, touching; the photo is the card's full height:
//
//   ┌───────┐┌──────────────────────┐
//   │       ││ Name  [★ Premier]    │  ← the pink pill beside the name
//   │       ││ Kind · $$            │  ← no distance (6609), no stars (6801)
//   │ photo ││ Open · until 03:30   │
//   │       ││ ◎ 116K · f 150K      │  ← small, grey; only what is known
//   │       ││ [      Reserve     ] │  ← black
//   │       ││ [+20% Buy][+50% Bid] │  ← green, blue; only what is live
//   └───────┘└──────────────────────┘
//
// The bonus buttons sit under Reserve in its column, with its width, height
// and corner (MESITA-7673; never a strip under the photo). Nothing sits on
// the photo.
//
// EVERY MAP CARD ONE HEIGHT (Pato, MESITA-6319), so the rail never jumps:
// 1 + 6 + (22 + 18 + 18 + 14) + 4 + 32 + 8 + 32 + 6 + 1 = 162, held at
// 164px whether or not the place has a bonus row or a counters line
// (MESITA-7687: the counters took the card's spare room, not more height).
// Buttons are 32 tall.
//
// Every button opens the app modal naming the place.

/** Every map card's height, in px (MESITA-6319). */
const MAP_CARD_MIN_H = "min-h-[164px]";

/** Photo 5, info 8. */
const RAIL_PAIR = "grid grid-cols-[5fr_8fr]";

/** The card on the map: the 5 · 8 pair with the rail's soft shadow. */
const RAIL_CARD = cn(
  RAIL_PAIR,
  MAP_CARD_MIN_H,
  "shadow-ds-card relative isolate w-full rounded-(--ds-radius-md)",
);

/** The info box, tightened so four lines and two button rows fit 164. */
const RAIL_INFO = cn(ROW_INFO, "gap-1 py-1.5");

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
  const kind = cardFacts(place).kind;
  const priced = cardFacts(place).price !== null;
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
      </button>

      <div className={RAIL_INFO}>
        <button
          type="button"
          onPointerDown={tap}
          onClick={onOpen}
          className={cn(
            "flex min-w-0 flex-col rounded-(--ds-radius-sm) text-left after:absolute after:inset-0 after:rounded-r-(--ds-radius-md) after:content-['']",
            focus,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-foreground min-w-0 truncate text-base leading-snug font-semibold tracking-tight">
              {place.name}
            </span>
            {isPremierPlace(place) ? <PremierPill /> : null}
          </span>
          {kind || priced ? (
            <span
              className="text-muted-foreground flex min-w-0 text-[15px] leading-[18px]"
              data-row-facts
            >
              <span className="min-w-0 truncate">{kind}</span>
              {/* The price keeps its width; the kind is what gets cut. */}
              <span className="shrink-0 whitespace-pre">
                <PriceSigns place={place} lead={kind ? " · " : undefined} />
              </span>
            </span>
          ) : null}
          <PlaceOpenLine
            place={place}
            className="text-foreground text-[15px] leading-[18px]"
          />
          <NetworkCounts place={place} className="h-3.5" />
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
