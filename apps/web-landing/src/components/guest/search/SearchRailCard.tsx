"use client";

import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeShareUrl } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { PremierAdBeacon } from "@/components/guest/home/PremierAdBeacon";
import { Skeleton } from "@/components/guest/home/Skeleton";
import { CardActions } from "@/components/guest/home/place-card";
import { PlaceBannerRow, PremierPill, listCardReservable } from "@/components/guest/home/offer-button";
import { PlaceFactsLines } from "@/components/guest/home/place-facts";
import { ROW_INFO, ROW_PHOTO } from "@/components/guest/home/place-grid-classes";

// THE MAP CARD (imported from the old guest web's SearchRailCard.tsx,
// f89818baa^; MESITA-6438): photo 5, info 8 (Pato, MESITA-5175), Home's card
// boxes on a 5fr · 8fr grid, touching:
//
//   ┌───────┐┌──────────────────────┐
//   │[Promo]││ Name                 │
//   │ photo ││ $$ · Kind            │
//   │       ││ ➤ 1.1 km · ★ 4.7 · Open
//   │       ││ [Reserve][Buy Credits]│  ← each only when it applies, phone mark
//   │       ││ [ Like ▯ ][ Share   ] │  ← Like opens /app, Share works here
//   └───────┘└──────────────────────┘
//
// THE PHONE WINS ON THE LOOK (apps/mobile search-card.tsx): EVERY MAP CARD ONE
// HEIGHT (Pato, MESITA-6319), the height of a card with the Reserve | Buy
// Credits row, whether or not this place has it, so a place with neither never
// shrinks the rail. The phone's MAP_CARD_HEIGHT: 1 + 8 + 22 + 2 + 40 + 2 + 8 +
// 32 + 8 + 32 + 8 + 1 = 164px. Buttons are 32 tall (Home's).
//
// The web cannot reserve, buy or like (MESITA-6431): those wear the small
// phone mark and open /app (Home's PlaceBannerRow and CardActions). Share
// sends the place's own mesita.ai/place/<slug> address.

/** The phone's MAP_CARD_HEIGHT, in px (MESITA-6319). */
export const MAP_CARD_MIN_H = "min-h-[164px]";

/** Photo 5, info 8. */
const RAIL_PAIR = "grid grid-cols-[5fr_8fr]";

/** The card on the map: the 5 · 8 pair with the rail's soft shadow. */
const RAIL_CARD = cn(RAIL_PAIR, MAP_CARD_MIN_H, "shadow-elev relative isolate w-full rounded-[22px]");

/** RailCard while the catalog loads (Pato, MESITA-2701): the same pair, the
 *  photo, three text bars and the two button rows, a card's height. */
export function RailCardSkeleton() {
  return (
    <div aria-hidden className={RAIL_CARD}>
      <Skeleton className="h-full w-full rounded-none rounded-l-[22px]" />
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
        <div className="mt-auto grid grid-cols-2 gap-2">
          <Skeleton className="h-8 rounded-[14px]" />
          <Skeleton className="h-8 rounded-[14px]" />
          <Skeleton className="h-8 rounded-[14px]" />
          <Skeleton className="h-8 rounded-[14px]" />
        </div>
      </div>
    </div>
  );
}

// ONE TAP OPENS the place (Pato, MESITA-2824); the ring marks the pin the rail
// is on. Reserve, Buy Credits, Like and Share are siblings of that tap target,
// so they never open the place.
export function RailCard({ place, selected, onOpen }: { place: Place; selected: boolean; onOpen: () => void }) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  // An ad slot (MESITA-4454): consumer-places-list marks it `ad: true`.
  const ad = place.ad === true;
  const reservable = listCardReservable(place);
  const offers = place.offers
    ? ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput)
    : null;
  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-inset";
  const tap = () => {
    if (ad) notePremierAd(place.id, "tap");
  };

  return (
    <div className={cn(RAIL_CARD, selected && "ring-foreground/40 ring-2")} data-rail-card>
      <PremierAdBeacon placeId={place.id} ad={ad} />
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
              <span className="text-5xl leading-none select-none">{placeholder.emoji}</span>
            ) : (
              <span className="text-3xl font-bold tracking-tight">{placeholder.text}</span>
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
            "flex min-w-0 flex-col gap-0.5 rounded-lg text-left after:absolute after:inset-0 after:rounded-r-[22px] after:content-['']",
            focus,
          )}
        >
          <p className="text-foreground line-clamp-1 text-base leading-snug font-semibold tracking-tight">{place.name}</p>
          <PlaceFactsLines place={place} compact />
        </button>
        {/* Taps between the buttons fall through to the name's stretched
            button; only the buttons catch them. */}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          <PlaceBannerRow name={place.name} offers={offers} reservable={reservable} className="pointer-events-auto gap-2" />
          <div className="pointer-events-auto">
            <CardActions name={place.name} shareUrl={placeShareUrl(place)} />
          </div>
        </div>
      </div>
    </div>
  );
}
