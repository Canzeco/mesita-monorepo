"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Heart } from "lucide-react";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { APP_PAGE } from "@/lib/anonymous";
import { placeHref } from "@/lib/place-route";
import { cardPhoto, isGoogleOnlyPlace, placePlaceholder } from "@/lib/place-placeholder";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { cardOfferBoxes, listCardReservable, PlaceBannerRow, PremierPill } from "./offer-button";
import { CARD_PHOTO } from "./place-grid-classes";
import { PlaceGridFacts } from "./place-facts";
import { PremierAdBeacon } from "./PremierAdBeacon";
import { HomeLikesBar } from "./HomeLikesBar";

/**
 * ONE PLACE ON HOME, the web's own card (MESITA-6480; the Round 4 board,
 * MESITA-6573; before it, the phone app's half-photo row, MESITA-6436). No
 * border, no fill, no shadow; 10px between its parts:
 *
 *   ┌────────────────────┐
 *   │ (Promoted)      (♡)│   photo 16:10, 16px corners; the white pill and
 *   └────────────────────┘   the 34px white heart sit 10px in; the heart
 *   Name                     opens /app (the web cannot like). Name 16px
 *   Tacos · $ · ★ 4.7 · 2 km  bold, one line; two grey 13px lines (Open
 *   Open · until 03:30        green, Closed red)
 *   (●●●) Ana and 7…         the like bar, when someone liked it (MESITA-5226)
 *   [ Reserve | Discounts ]  38px, 6px apart, each opens /app; one alone
 *                            fills the row, neither draws no row
 *
 * No Share on the card (the place's modal keeps Share, MESITA-6573).
 *
 * `wide`: the only place in the answer. Photo beside the facts on a wide
 * centre (above it on a phone) and a larger name; the same heart on the
 * photo, and no Like · Share buttons (Share lives in the modal, MESITA-6573).
 *
 * The photo and the facts open the place (/place/<slug>, J5). A Google-only
 * row has no profile yet: its card opens /app, where Add lives.
 */
export function PlaceRowCard({
  place,
  ad = false,
  likesBar = false,
  wide = false,
}: {
  place: Place;
  /** The row sits in an ad slot (MESITA-4454, H4): its id is in the rank's
   *  `adIds`. A Premier place in an organic slot wears its seal only. */
  ad?: boolean;
  /** Home's ranked rows (MESITA-5226): the like bar when someone liked it. */
  likesBar?: boolean;
  /** The one place in the answer (MESITA-6480). */
  wide?: boolean;
}) {
  const t = useT();
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offersOf = google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  const prepay = !google && cardOfferBoxes(offersOf).length > 0;
  const likes =
    likesBar && !google && place.likes && place.likes.total > 0 && place.likes.faces.length > 0
      ? place.likes
      : null;
  const target = google ? "/app" : placeHref(place.slug || place.id);
  // THE OPEN PLACE IS OUTLINED (MESITA-6437): on a desktop the place opens
  // in the right column beside this feed, so its card says which one it is.
  const pathname = usePathname() ?? "";
  const selected =
    !google &&
    (pathname === target ||
      pathname.startsWith(`${target}/`) ||
      pathname === placeHref(place.id) ||
      pathname.startsWith(`${placeHref(place.id)}/`));

  const openCard = () => {
    if (ad) notePremierAd(place.id, "tap");
  };
  // FROM `/` A CARD IS A PLAIN LINK (MESITA-6437). `/` is drawn outside the
  // (guest) group (app/page.tsx), so a soft navigation from it would open the
  // place column with an empty centre. A full load of /place/<slug> draws the
  // same columns: Home's feed in the centre, the place on the right.
  const Anchor = pathname === "/" ? "a" : Link;
  const open = (children: ReactNode, className: string, label?: string) => (
    <Anchor href={target} onClick={openCard} aria-label={label} className={className}>
      {children}
    </Anchor>
  );
  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

  const picture = (
    <div className="relative">
      {open(
        <>
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes={wide ? "(max-width: 640px) 100vw, 640px" : "(max-width: 640px) 100vw, 360px"}
              className="object-cover object-center"
            />
          ) : (
            <span
              className="text-muted-foreground absolute inset-0 flex items-center justify-center"
              data-placeholder={placeholder.kind}
            >
              <span
                className={cn(
                  "leading-none select-none",
                  placeholder.kind === "emoji" ? "text-5xl" : "text-3xl font-bold tracking-tight",
                )}
                aria-hidden
              >
                {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
              </span>
            </span>
          )}
          {isPremierPlace(place) ? <PremierPill variant="grid" /> : null}
        </>,
        cn(CARD_PHOTO, wide && "@[640px]:aspect-[3/2]", focus),
        t("home.card.open", { place: place.name }),
      )}
      {google ? null : (
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.likeInApp", { place: place.name })}
          className="focus-visible:ring-primary absolute top-2.5 right-2.5 z-10 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-white text-[#171717] transition outline-none hover:bg-[#f4f4f4] focus-visible:ring-2"
          data-tile-save
        >
          <Heart className="h-[17px] w-[17px]" strokeWidth={2} aria-hidden />
        </Link>
      )}
    </div>
  );

  return (
    <li
      className={cn(
        "relative flex min-w-0 list-none flex-col gap-2.5 max-md:hidden",
        wide && "col-span-full @[640px]:grid @[640px]:grid-cols-[3fr_2fr] @[640px]:gap-6",
        selected && "lg:ring-primary rounded-2xl lg:ring-2 lg:ring-offset-4",
      )}
      data-row-card
      data-wide={wide || undefined}
      data-selected={selected || undefined}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {picture}
      <div className={cn("flex min-w-0 flex-col gap-2.5", wide && "@[640px]:py-2")}>
        {open(
          <>
            <p
              className={cn(
                "text-foreground font-bold tracking-tight",
                wide ? "text-2xl leading-tight" : "truncate text-base leading-snug",
              )}
            >
              {place.name}
            </p>
            <PlaceGridFacts place={place} />
          </>,
          cn("flex min-w-0 flex-col gap-1 rounded-lg text-left", focus),
        )}
        {likes ? <HomeLikesBar likes={likes} /> : null}
        <PlaceBannerRow
          name={place.name}
          offers={prepay ? offersOf : null}
          reservable={reservable}
          size="grid"
          className="gap-1.5"
        />
      </div>
    </li>
  );
}
