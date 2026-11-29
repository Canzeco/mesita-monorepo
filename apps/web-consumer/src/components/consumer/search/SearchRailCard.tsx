"use client";

import type { ReactNode } from "react";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { placeOffersPath, placeReservePath } from "@/lib/consumer-route-contract";
import {
  cardPhoto,
  isGoogleOnlyPlace,
  placePlaceholder,
} from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { isAdPlace } from "@/lib/catalog-modes";
import { notePremierAd } from "@/lib/premier-ads";
import { PremierAdBeacon } from "@/components/consumer/PremierAdBeacon";
import { Skeleton } from "@/components/shared";
import { CARD_ACTIONS_ROW, CARD_BUTTON_BOX, CardActions } from "@/components/consumer/place-card";
import { PlaceBannerRow, PremierPill, listCardReservable } from "@/components/consumer/offer-button";
import { PlaceFactsLines } from "@/components/consumer/home/place-facts";
import { ROW_INFO, ROW_PAIR, ROW_PHOTO } from "@/components/consumer/home/place-grid-classes";

// THE HOME CARD, ON THE MAP (Pato, 2026-11-29, MESITA-5171, his sketch and
// pick E of five candidates): no strip over the card. Half photo, half
// info, touching, the Home card's own boxes (ROW_PAIR, ROW_PHOTO, ROW_INFO):
//
//   ┌──────────┐┌──────────────────┐
//   │  photo   ││ Name             │
//   │          ││ $$ · Kind        │
//   │          ││ ➤ 1.1 km · ★ 4.7 │
//   │[Premier] ││ [Reserve][Prepay]│
//   └──────────┘│ [ Save ][ Share ]│
//               └──────────────────┘
//
// The photo is at least square and stretches when the info side needs more.
// Premier is the gold box along the photo's bottom; Reserve and Prepay share
// a row, each only when it applies; Save · Share under them. It was a black
// Premier · Reserve · Prepay strip over a 134px card (MESITA-3327 to
// MESITA-5141), the credit chip on the photo (MESITA-5136) and no distance.

/** The Add card's height (AddPlaceButton): a card's least height, the two
 *  squares side by side. */
export const RAIL_CARD_HEIGHT_CLASS = "aspect-[2/1]";

/** The card on the map: the Home pair with the rail's soft shadow. */
const RAIL_CARD = cn(ROW_PAIR, "shadow-elev relative isolate w-full rounded-2xl");

/** RailCard while the catalog loads (Pato, MESITA-2701: "the placeholders
 *  must be similar to the page you are loading, like the sizes"): the same
 *  pair, the square photo, three text bars and the two button rows. */
export function RailCardSkeleton() {
  return (
    <div aria-hidden className={RAIL_CARD}>
      <Skeleton className="aspect-square w-full rounded-none rounded-l-2xl" />
      <div className={ROW_INFO}>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3.5 w-1/2" />
        <Skeleton className="h-3.5 w-3/5" />
        <div className={cn(CARD_ACTIONS_ROW, "mt-auto")}>
          <Skeleton className={CARD_BUTTON_BOX} />
          <Skeleton className={CARD_BUTTON_BOX} />
        </div>
      </div>
    </div>
  );
}

// One floating catalog card on the bottom rail.
// ONE TAP OPENS the card's detail (Pato, MESITA-2824: the old select-first
// tap read as "nothing opens"); the ring marks the pin the rail is on.
// Reserve, Prepay, Save and Share are siblings of that tap target, so they
// never open the place.
export function RailCard({
  place,
  selected,
  onOpen,
  saved,
  onSave,
  onShare,
  photoOverlay,
}: {
  place: Place;
  selected: boolean;
  onOpen: () => void;
  saved: boolean;
  onSave: () => void;
  onShare: () => void;
  /** Drawn over the photo, e.g. Search's score readout (MESITA-2877). */
  photoOverlay?: ReactNode;
}) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const ad = isAdPlace(place);
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offers = google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-inset";
  const tap = () => {
    if (ad) notePremierAd(place.id, "tap");
  };

  return (
    <div className={cn(RAIL_CARD, selected && "ring-primary/40 ring-2")} data-rail-card>
      <PremierAdBeacon placeId={place.id} ad={ad} />
      <button
        type="button"
        onPointerDown={tap}
        onClick={onOpen}
        aria-label={`Open ${place.name}`}
        className={cn(ROW_PHOTO, "block text-left", focus)}
      >
        {/* The square, in the flow, so the card is at least this tall. */}
        <span aria-hidden className="block aspect-square w-full" />
        {photo ? (
          <SizedImage
            src={photo}
            size="card"
            alt=""
            fill
            sizes="(max-width: 768px) 50vw, 240px"
            className="border-0 object-cover outline-none"
          />
        ) : (
          <span
            className="text-muted-foreground absolute inset-0 flex items-center justify-center"
            data-placeholder={placeholder.kind}
            aria-hidden
          >
            {placeholder.kind === "emoji" ? (
              <span className="text-5xl leading-none select-none">{placeholder.emoji}</span>
            ) : (
              <span className="text-3xl font-bold tracking-tight">{placeholder.text}</span>
            )}
          </span>
        )}
        {photoOverlay}
        {/* PREMIER ALONG THE PHOTO'S BOTTOM (MESITA-5171), the photo's width. */}
        {isPremierPlace(place) ? <PremierPill placement="save" className="right-2 w-auto" /> : null}
      </button>

      <div className={ROW_INFO}>
        <button
          type="button"
          onPointerDown={tap}
          onClick={onOpen}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 rounded-lg text-left after:absolute after:inset-0 after:rounded-r-2xl after:content-['']",
            focus,
          )}
        >
          <p className="text-foreground line-clamp-2 text-base leading-snug font-semibold tracking-tight">{place.name}</p>
          <PlaceFactsLines place={place} />
        </button>
        {/* Taps between the buttons fall through to the name's stretched
            button; only the buttons catch them. */}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          <PlaceBannerRow
            name={place.name}
            placeId={place.id}
            halves
            offers={offers}
            hours={place.hours}
            timezone={place.timezone}
            reservable={reservable}
            reserveHref={placeReservePath(place.slug || place.id)}
            offerHref={placeOffersPath(place.slug || place.id, "prepayment")}
            className="pointer-events-auto gap-2"
          />
          <div className="pointer-events-auto">
            <CardActions
              buttonClassName="bg-card border-border hover:bg-muted border"
              name={place.name}
              saved={saved}
              onSave={onSave}
              onShare={onShare}
              // A Google-only card generates its profile instead (MESITA-2843).
              onGenerate={google ? onOpen : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
