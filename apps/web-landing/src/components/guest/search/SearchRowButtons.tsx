"use client";

import Link from "next/link";

import type { OfferInput } from "@mesita/place-profile";
import { VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { APP_PAGE } from "@/lib/anonymous";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { placeShareUrl } from "@/lib/place-route";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { AppMark, CardActions, OffLock } from "../home/place-card";
import { cardOfferBoxes, listCardReservable } from "../home/offer-button";
import { CARD_ACTIONS_ROW, CARD_BUTTON_BOX } from "../home/place-grid-classes";
import { Skeleton } from "../home/Skeleton";

// A SEARCH ROW'S FOUR BUTTONS (MESITA-6609, Pato 2026-12-10: "sí tienen que
// tener el botón de like, de share y el botón de reservar y el botón de
// créditos"; it reverses MESITA-6571's "no buttons in rows"). The phone
// app's place item: Like · Share on one row (Home's CardActions: Like opens
// /app, Share sends https://mesita.ai/place/<slug>), Reserve red · the green
// credits button on the next, its word Home's `home.card.discounts`
// (MESITA-6579). Both open /app and wear the small phone mark, as Home's
// cards do. Search's rows draw BOTH cells always: a place that takes no
// reservations, or sells no credits, shows that cell grey and not clickable,
// never hidden (Pato: "if no reserve nor credits, put that button disabled").
// Home's PlaceBannerRow hides a missing cell, so Search draws its own pair
// from Home's same rules (listCardReservable, cardOfferBoxes).

/** One cell: a word, centred, never wrapped; the phone mark in its corner. */
const OFFER_CELL = cn(
  CARD_BUTTON_BOX,
  "relative flex min-w-0 items-center justify-center px-2 font-sans text-sm font-semibold whitespace-nowrap outline-none",
);
const LIVE =
  "transition hover:opacity-90 active:scale-[0.99] focus-visible:ring-primary focus-visible:ring-2";
/** A cell the place does not offer: grey, not clickable. */
const OFF = "bg-muted text-muted-foreground cursor-not-allowed";
const CORNER_MARK = "absolute top-1 right-1 h-2.5 w-2.5";

/** What a row may offer, on Home's rules: Reserve with the switch on and a
 *  phone; credits while a voucher is on sale. A Google-only row has
 *  neither. */
export function searchRowOffers(place: Place): {
  reservable: boolean;
  creditsPct: number | null;
} {
  if (isGoogleOnlyPlace(place)) return { reservable: false, creditsPct: null };
  const offers = place.offers
    ? ({
        ...place.offers,
        vouchers_on_sale: place.vouchers_on_sale,
      } as OfferInput)
    : null;
  const box = cardOfferBoxes(offers)[0];
  return {
    reservable: listCardReservable(place),
    creditsPct: box ? box.pct : null,
  };
}

/** Reserve | credits, two equal halves 8px apart, both always drawn. */
export function SearchOfferPair({ place }: { place: Place }) {
  const t = useT();
  const { reservable, creditsPct } = searchRowOffers(place);
  const word = t("home.card.discounts");
  return (
    <div className={CARD_ACTIONS_ROW} data-place-banner>
      {reservable ? (
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.reserveInApp", { place: place.name })}
          className={cn(OFFER_CELL, LIVE, "bg-reserve text-reserve-foreground")}
          data-tile-reserve
        >
          Reserve
          <AppMark className={CORNER_MARK} />
        </Link>
      ) : (
        <button
          type="button"
          disabled
          className={cn(OFFER_CELL, OFF)}
          data-tile-reserve="off"
        >
          <OffLock />
          Reserve
        </button>
      )}
      {creditsPct !== null ? (
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.creditsInApp", {
            words: `${word} +${creditsPct}%`,
            place: place.name,
          })}
          className={cn(OFFER_CELL, LIVE, VOUCHER_TONE.voucher_1000)}
          data-tile-bonus
        >
          <span className="truncate">{word}</span>
          <AppMark className={CORNER_MARK} />
        </Link>
      ) : (
        <button
          type="button"
          disabled
          className={cn(OFFER_CELL, OFF)}
          data-tile-bonus="off"
        >
          <OffLock />
          <span className="truncate">{word}</span>
        </button>
      )}
    </div>
  );
}

/** Like · Share over Reserve · credits. */
export function SearchRowButtons({
  place,
  className,
}: {
  place: Place;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)} data-row-buttons>
      <CardActions name={place.name} shareUrl={placeShareUrl(place)} />
      <SearchOfferPair place={place} />
    </div>
  );
}

/** The four buttons while the catalog loads: two rows of two blocks. */
export function SearchRowButtonsSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-hidden>
      {[0, 1].map((row) => (
        <div key={row} className={CARD_ACTIONS_ROW}>
          <Skeleton className={CARD_BUTTON_BOX} />
          <Skeleton className={CARD_BUTTON_BOX} />
        </div>
      ))}
    </div>
  );
}
