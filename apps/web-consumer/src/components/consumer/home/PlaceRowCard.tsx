"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { placeHref } from "@/lib/place-route";
import {
  cardPhoto,
  isGoogleOnlyPlace,
  placePlaceholder,
} from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { href } from "@/lib/routes/href";
import type { LiveTable } from "@/lib/use-live-reservations";
import { CardActions } from "@/components/consumer/place-card";
import { cardOfferBoxes, PlaceBannerRow, PremierPill, listCardReservable } from "@/components/consumer/offer-button";
import { ROW_INFO, ROW_PAIR, ROW_PHOTO } from "./place-grid-classes";
import { PlaceFactsLines } from "./place-facts";
import { notePremierAd } from "@/lib/premier-ads";
import { PremierAdBeacon } from "@/components/consumer/PremierAdBeacon";
import { HomeLikesBar } from "./HomeLikesBar";

/**
 * One place in Places 3.0 (Pato, MESITA-3662: "image at the left and
 * information at the right, two squares, information with buttons"):
 *
 *   ┌─────────┐ ┌────────────────┐
 *   │  photo  │ │ Name            │   16px, up to two lines
 *   │         │ │ [ Premier     ] │   blue, the width of Reserve (MESITA-5046)
 *   │         │ │ $ · Tacos       │   ink only (MESITA-5041)
 *   │         │ │ ★ 4.7 · 0.4 km  │
 *   │         │ │ ◷ Open · until 3│
 *   │         │ │[Welcome +100%]  │   every offer as a chip (MESITA-4207)
 *   │         │ │[Small +10%] …   │
 *   └─────────┘ │[♡ Save][Share]  │
 *               └────────────────┘
 *
 * The photo square and the text open the place; Save and Share are the
 * shared CardActions (a Google-only place gets Generate Profile instead), so
 * a tap on them never navigates. THE PHOTO STAYS CLEAN (Pato, MESITA-3664:
 * "remove the offer icon from the image. keep the image clean.
 * you have a lot of space at the right. fucking use it"): the offers are the
 * offer chips in the info square, just above Save · Share, one per voucher
 * this guest can buy (MESITA-4207; the rotating OfferButton from MESITA-3665
 * before); a chip opens the place's Offers with that voucher ticked.
 */
export function PlaceRowCard({
  place,
  saved,
  onToggle,
  onShare,
  onOpen,
  onOpenGoogle,
  table = null,
  ad = false,
  likesBar = false,
}: {
  /** Home's ranked rows only (MESITA-5226): the white like bar when the
   *  card has no Prepay and no Reserve. Saved rows pass false. */
  likesBar?: boolean;
  place: Place;
  /** The row sits in an ad slot (MESITA-4454, H4): its id is in the rank's
   *  `adIds`. A Premier place in an organic slot passes false and wears its
   *  seal only. The place link carries no ad context (M7). */
  ad?: boolean;
  /** The guest's live table here, if any (MESITA-4453). */
  table?: LiveTable | null;
  saved: boolean;
  onToggle: () => void;
  onShare: () => void;
  /** Any open of the card, for analytics. */
  onOpen?: () => void;
  /** The explicit open for a Google-only card (get-or-create, then route). */
  onOpenGoogle?: () => void;
}) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offersOf = google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  const prepay = !google && cardOfferBoxes(offersOf).length > 0;
  // TWO SLOTS, THE EMPTY ONE IS SOCIAL PROOF (Pato, 2026-11-30, MESITA-5248:
  // "there is only space for 2 buttons. but in the case 1 button is left, you
  // can use social proof, a gray button … last three persons that liked"):
  // Prepay (green) and Reserve (red; a live table says its status) each own a slot; when either is
  // missing, the grey "like this" bar takes it, if someone liked the place.
  // MESITA-5226 showed it only when both were missing.
  // SOCIAL PROOF ON TOP, ALWAYS (Pato, 2026-11-30, MESITA-5348: "put the
  // social proof above … it is more important"): whenever someone liked the
  // place, over Reserve | Prepay; MESITA-5248 used it only to fill a slot.
  const likes =
    likesBar && !google && place.likes && place.likes.total > 0 && place.likes.faces.length > 0
      ? place.likes
      : null;

  const openCard = () => {
    if (ad) notePremierAd(place.id, "tap");
    onOpen?.();
  };
  const open = (children: ReactNode, className: string, label?: string) =>
    google ? (
      <button
        type="button"
        onClick={() => {
          openCard();
          onOpenGoogle?.();
        }}
        aria-label={label}
        className={className}
      >
        {children}
      </button>
    ) : (
      <Link
        href={placeHref(place.slug || place.id)}
        onClick={openCard}
        aria-label={label}
        className={className}
      >
        {children}
      </Link>
    );

  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2";

  return (
    <li className={cn(ROW_PAIR, "relative")} data-row-card>
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {open(
        <>
          {/* The square lives here, in the flow, so the row is at least
              this tall. The info side can be taller (MESITA-5024); this
              cell stretches with it and the picture still covers it. */}
          <span aria-hidden className="block aspect-square w-full" />
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="(max-width: 640px) 50vw, 240px"
              className="object-cover object-center"
            />
          ) : (
            <div
              className="text-muted-foreground absolute inset-0 flex items-center justify-center"
              data-placeholder={placeholder.kind}
            >
              <span
                className={cn(
                  "leading-none select-none",
                  placeholder.kind === "emoji"
                    ? "text-4xl"
                    : "text-2xl font-bold tracking-tight",
                )}
                aria-hidden
              >
                {placeholder.kind === "emoji"
                  ? placeholder.emoji
                  : placeholder.text}
              </span>
            </div>
          )}
          {isPremierPlace(place) ? <PremierPill placement="top" /> : null}
          {/* THE PHOTO KEEPS PREMIER ONLY (Pato, 2026-11-29, MESITA-5164:
              "don't display current balance … leave premier on image"): no
              Credits box, and Prepay moved to the info side over Reserve. */}
        </>,
        cn(ROW_PHOTO, "block", focus),
        `Open ${place.name}`,
      )}

      <div className={ROW_INFO}>
        {/* THE WHOLE SQUARE OPENS THE PROFILE (Pato, MESITA-3797: "all this
            box must be clickable … there is a dead spot between name and
            buttons"): the name's link stretches over the square (after:
            inset-0); the offer and Save · Share sit above it on their own. */}
        {open(
          <>
            {/* BIGGER (Pato, MESITA-4418: "make the fucking text bigger"):
                the name at 16px over one fact per line at 14px. */}
            <p className="line-clamp-2 text-base leading-snug font-semibold tracking-tight">
              {place.name}
            </p>
            <PlaceFactsLines place={place} />
          </>,
          cn(
            "flex min-w-0 flex-col gap-0.5 rounded-lg text-left after:absolute after:inset-0 after:rounded-r-2xl after:content-['']",
            focus,
          ),
        )}
        {/* ONE BUTTON GRID (Pato, MESITA-3665: "fix the spacing between the
            boxes buttons, like keep an ordered grid"): the offer line and
            Save · Share share one block pinned to the square's bottom, 8px
            apart both ways, the gap Save and Share already keep. */}
        {/* NO DEAD GAPS (autoplan design review, MESITA-4207): the block lets
            taps between chips through to the name's stretched link (the dead
            spot MESITA-3797 removed); only the chips and Save · Share catch them. */}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          {likes ? <HomeLikesBar likes={likes} /> : null}
          {/* RESERVE | PREPAY ON ONE ROW, WORDS ONLY (Pato, 2026-11-30,
              MESITA-5348: "put reserve and prepay in the same row, 2
              columns … just the word reserve and the word prepay"): two
              equal halves, one alone takes the row; Prepay opens Offers at
              Prepay (MESITA-5165). Prepay stacked over Reserve with a "+N%"
              box before (MESITA-5164). THE GREEN ONE SAYS "BUY CREDITS"
              (Pato, 2026-12-04, MESITA-5539); sharing the row, both are
              their word alone (PlaceBannerRow's `bare`). */}
          <PlaceBannerRow
            name={place.name}
            placeId={place.id}
            halves
            bare
            offers={prepay ? offersOf : null}
            reservable={reservable}
            reserveLabel={table && !google ? table.label : undefined}
            reserveStatus={table && !google ? table.status : undefined}
            reserveDetail={table?.when}
            reserveHref={href("placeReserve", { id: place.slug || place.id })}
            offerHref={href("placeOffers", { id: place.slug || place.id }, { rewards: "prepayment" })}
            className="pointer-events-auto gap-2"
          />
          <div className="pointer-events-auto">
          <CardActions
            // LIGHT GREY AGAIN (Pato, 2026-11-30, MESITA-5259: "not dark dark
            // but gray, kinda the gray light"): CardActions' own grey; the
            // white-with-hairline of MESITA-4432 is gone.
            name={place.name}
            saved={saved}
            onSave={onToggle}
            onShare={onShare}
            onGenerate={
              google
                ? () => {
                    onOpen?.();
                    onOpenGoogle?.();
                  }
                : undefined
            }
          />
          </div>
        </div>
      </div>
    </li>
  );
}
