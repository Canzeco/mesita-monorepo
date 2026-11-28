"use client";

import type { ReactNode } from "react";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { placeHref } from "@/lib/place-route";
import { placeReservePath } from "@/lib/consumer-route-contract";
import {
  cardPhoto,
  isGoogleOnlyPlace,
  placePlaceholder,
} from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { isAdPlace } from "@/lib/catalog-modes";
import { notePremierAd } from "@/lib/premier-ads";
import { PlaceBalanceChip } from "@/components/consumer/place-balance";
import { PremierAdBeacon } from "@/components/consumer/PremierAdBeacon";
import { Skeleton } from "@/components/shared";
import {
  CARD_ACTIONS_ROW,
  CARD_BUTTON_BOX,
  CardActions,
  PriceKindRow,
  StarsOpenRow,
  cardFacts,
} from "@/components/consumer/place-card";
import { PlaceBannerRow, listCardReservable, offerSlides } from "@/components/consumer/offer-button";

// FOUR ROWS, SHORTER (Pato, MESITA-2859: "name, select / price, category /
// stars, open/close thats it don't mention the hour / buttons — so now its
// four lines, not five — so the boxes are a bit shorter"): name (+ mark);
// $$ · category; ★ rating (reviews) · Open or Closed; Save and Share. 12px
// inside, the three text rows (64px), 12px, the buttons (32px), 12px: 134px
// with the border. The photo is the inner height, square.
//
// Was: FIVE ROWS, TALLER STILL (Pato, MESITA-2674: "name / price, category /
// stars / time / buttons, 5 rows"): name; $$ · category; ★ rating
// (reviews); hours; Save and Share. 156px with the border; the photo is the
// inner height, square, so the buttons start at its width + 12px.
//
// TALLER, FOUR ROWS (Pato, MESITA-2668: "make the profile bigger here.
// taller", then "include the buttons to see: Name / Category, Price Range /
// Hours / Like Share"): 12px inside on every side, the three text rows
// (64px), 12px, then Save and Share (32px). 134px with the 1px border; the
// photo is the inner height, square. No distance on this card: "the map is
// implicit".

/** Every catalog rail card is this tall. Missing rows must not shrink a
 *  neighbor — the peek strip has to line up, and the square thumb stays the
 *  same size on every page. */
export const RAIL_CARD_HEIGHT_CLASS = "h-[8.375rem]";
/** A card with the promo strip: the same card under a 32px strip (Pato,
 *  MESITA-3327: "if the place offers promos, mention the promos at the top,
 *  just as one of the prev version"; MESITA-3246's coupon stood there). The
 *  rail aligns to its foot, so only the strips stand up. */
const RAIL_CARD_WITH_STRIP_HEIGHT_CLASS = "h-[10.375rem]";
/** The strip as the card's top edge: square corners, a hairline under it. */
const RAIL_CARD_STRIP = "border-fact-price/30 shrink-0 rounded-none border-b";

/** The photo and text row: the card's 132px inner height, explicit so the square
 *  photo's h-full holds. The discount strip that stood above it left with the
 *  discount product (MESITA-3299). */
const RAIL_CARD_ROW = "flex h-[8.25rem] shrink-0 items-stretch";

/** The card's frame, its text column and where Save · Share sit: one set
 *  for RailCard and RailCardSkeleton, so the loading card cannot drift
 *  from the loaded one. */
export const RAIL_CARD_FRAME =
  "border-border bg-card/95 shadow-elev relative isolate w-full overflow-hidden rounded-2xl border backdrop-blur";
export const RAIL_CARD_TEXT = "flex min-w-0 flex-1 flex-col gap-0.5 px-3 pt-3";
/** Save · Share under the text column: the left edge is the square photo
 *  (the 132px inner height) plus the column's 12px. */
const RAIL_CARD_ACTIONS =
  "absolute right-3 bottom-3 left-[calc(8.375rem+10px)]";

/** A THIRD-WIDTH PHOTO (Pato, 2026-11-11, MESITA-3699, on Activity ›
 *  Favorites: "to keep nice UI, image must be 1/3"): on a full-width row
 *  the square thumb read small. The photo is a third of the card, full
 *  height, cropped to fill; Save · Share start a third in plus 12px.
 *  ALWAYS A THIRD (Pato, 2026-11-28, MESITA-5097: "the image in carousel
 *  must always be 33.33% … with Premier, Reserve, Offers everything would
 *  be aligned"): the Search rail too, so the photo sits under the band's
 *  first third. */
const PHOTO_SQUARE = "aspect-square h-full w-auto";
const PHOTO_THIRD = "h-full w-1/3";
const RAIL_CARD_ACTIONS_THIRD = "absolute right-3 bottom-3 left-[calc(100%/3+12px)]";

/** One 20px text row of the card in loading: a bar at the line's type size
 *  (16px name, 14px facts), centred on the row's line box. */
function RailRowSkeleton({ bar }: { bar: string }) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={bar} />
    </div>
  );
}

/** RailCard while the catalog loads (Pato, MESITA-2701: "the placeholders
 *  must be similar to the page you are loading, like the sizes"): the same
 *  frame, the square thumb at the inner height, the three 20px rows (name ·
 *  $$ category · ★ rating Open) and Save · Share where CardActions
 *  sits, so nothing moves when the cards land. */
export function RailCardSkeleton({ photoThird = true }: { photoThird?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(RAIL_CARD_FRAME, RAIL_CARD_HEIGHT_CLASS)}
    >
      <div className="absolute inset-0 flex flex-col">
        <div className={RAIL_CARD_ROW}>
          <Skeleton className={cn(photoThird ? PHOTO_THIRD : PHOTO_SQUARE, "shrink-0 rounded-none")} />
          <div className={RAIL_CARD_TEXT}>
            <RailRowSkeleton bar="h-4 w-3/4" />
            <RailRowSkeleton bar="h-3.5 w-1/2" />
            <RailRowSkeleton bar="h-3.5 w-3/5" />
          </div>
        </div>
      </div>
      <div className={cn(CARD_ACTIONS_ROW, photoThird ? RAIL_CARD_ACTIONS_THIRD : RAIL_CARD_ACTIONS)}>
        <Skeleton className={CARD_BUTTON_BOX} />
        <Skeleton className={CARD_BUTTON_BOX} />
      </div>
    </div>
  );
}

// One floating catalog card on the bottom rail.
// ONE TAP OPENS the card's detail (Pato, MESITA-2824: the old select-first
// tap read as "nothing opens"); the ring marks the pin the rail is on. Save
// and Share are siblings of that tap target, so they never open.
//
// ALSO ME › FAVORITES' ROW (Pato, MESITA-2698: "in favorites use this style
// … the horizontal style to save things"). There it has no map, and
// `withDistance` puts the distance back on row three.

export function RailCard({
  place,
  selected,
  onOpen,
  saved,
  onSave,
  onShare,
  withDistance = false,
  photoOverlay,
  photoThird = true,
}: {
  place: Place;
  selected: boolean;
  onOpen: () => void;
  saved: boolean;
  onSave: () => void;
  onShare: () => void;
  withDistance?: boolean;
  /** Drawn over the photo, e.g. Search's score readout (MESITA-2877). */
  photoOverlay?: ReactNode;
  /** The photo is a third of the card's width (Favorites, MESITA-3699). */
  photoThird?: boolean;
}) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  // THE HOME TILE'S FACTS, THE HOME TILE'S SCALE (Pato, MESITA-2651: "the
  // preview must show the same preview information"), from the same module
  // (place-card.tsx): name (+ the Premier mark, rosette and level alone:
  // the text column is narrow, MESITA-2925); $$ · category; ★ rating
  // (reviews) · Open or Closed.
  const facts = cardFacts(place);
  // The offer strip, the Home tile's rotating offers on the same beat
  // (MESITA-3444, rotating since MESITA-3467); none = no strip.
  const ad = isAdPlace(place);
  const google = isGoogleOnlyPlace(place);
  const slides = google ? [] : offerSlides(place);
  const reservable = !google && listCardReservable(place);
  const premier = isPremierPlace(place);
  const banner = reservable || slides.length > 0 || premier;

  return (
    <div
      className={cn(
        RAIL_CARD_FRAME,
        banner ? RAIL_CARD_WITH_STRIP_HEIGHT_CLASS : RAIL_CARD_HEIGHT_CLASS,
        selected && "border-primary ring-primary/30 ring-2 ring-inset",
      )}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {banner ? (
        <div className="absolute inset-x-0 top-0 z-20 flex flex-col">
            <PlaceBannerRow
              name={place.name}
              placeId={place.id}
              offers={google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput)}
              hours={place.hours}
              timezone={place.timezone}
              reservable={reservable}
              reserveHref={placeReservePath(place.slug || place.id)}
              offerHref={placeHref(place.slug || place.id)}
              premier={premier}
              // All black on the map (MESITA-5141): no cell reads as a pin.
              mono
              className="gap-0"
              cellClassName={RAIL_CARD_STRIP}
            />
        </div>
      ) : null}
      <button
        type="button"
        // ONE TAP OPENS (Pato, MESITA-2824: a card that only selected read
        // as "nothing opens"). The select-then-open dance stays on the pins;
        // a card the guest taps is the deliberate open, Google-only included
        // (the opening screen creates, never this tap).
        onPointerDown={() => {
          if (ad) notePremierAd(place.id, "tap");
        }}
        onClick={onOpen}
        className={cn(
          "focus-visible:ring-primary absolute inset-x-0 bottom-0 flex flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-inset",
          banner ? "top-8" : "top-0",
        )}
      >
        <div className={RAIL_CARD_ROW}>
          {/* Square thumb, card stays a wide rectangle. Bleeds to the card edge
            — clip only, no inner radius or stroke. Height is the locked card
            height; width matches so the box is always 1:1. */}
          <div className={cn("bg-muted relative shrink-0 overflow-hidden", photoThird ? PHOTO_THIRD : PHOTO_SQUARE)}>
            {photo ? (
              <SizedImage
                src={photo}
                size="card"
                alt={place.name}
                fill
                sizes={photoThird ? "(max-width: 768px) 34vw, 320px" : "140px"}
                className="border-0 object-cover outline-none"
              />
            ) : (
              // The Home tile's no-photo face: the light fill and the
              // category's emoji (MESITA-2664, MESITA-2667).
              <span
                className="text-muted-foreground absolute inset-0 flex items-center justify-center"
                data-placeholder={placeholder.kind}
                aria-hidden
              >
                {placeholder.kind === "emoji" ? (
                  <span className="text-5xl leading-none select-none">
                    {placeholder.emoji}
                  </span>
                ) : (
                  <span className="text-3xl font-bold tracking-tight">
                    {placeholder.text}
                  </span>
                )}
              </span>
            )}
            {/* A CLEAN PHOTO (MESITA-5094): Premier lives in the top band now. */}
            {photoOverlay}
            {/* The guest's credit here (MESITA-5136). */}
            {google ? null : <PlaceBalanceChip placeId={place.id} size="thumb" />}
          </div>
          <div className={cn("text-foreground", RAIL_CARD_TEXT)}>
            <p className="truncate font-sans text-base leading-5 font-semibold tracking-tight">
              {place.name}
            </p>
            <PriceKindRow facts={facts} />
            <StarsOpenRow facts={facts} withDistance={withDistance} />
          </div>
        </div>
      </button>
      {/* Under the text column (RAIL_CARD_ACTIONS). */}
      <CardActions
        name={place.name}
        saved={saved}
        onSave={onSave}
        onShare={onShare}
        // A Google-only card generates its profile instead (MESITA-2843).
        onGenerate={isGoogleOnlyPlace(place) ? onOpen : undefined}
        className={photoThird ? RAIL_CARD_ACTIONS_THIRD : RAIL_CARD_ACTIONS}
      />
    </div>
  );
}
