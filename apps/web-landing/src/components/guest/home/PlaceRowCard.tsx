"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { placeHref, placeShareUrl } from "@/lib/place-route";
import { cardPhoto, isGoogleOnlyPlace, placePlaceholder } from "@/lib/place-placeholder";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { cardOfferBoxes, listCardReservable, PlaceBannerRow, PremierPill } from "./offer-button";
import { CardActions } from "./place-card";
import { CARD_PHOTO } from "./place-grid-classes";
import { PlaceGridFacts } from "./place-facts";
import { PremierAdBeacon } from "./PremierAdBeacon";
import { HomeLikesBar } from "./HomeLikesBar";

/**
 * ONE PLACE ON HOME, the web's own card from md (MESITA-6611's canvas; the
 * Round 4 board's before it, MESITA-6573). No border, no fill, no shadow;
 * 12px between its parts:
 *
 *   ┌────────────────────┐
 *   │ (Promoted)         │   photo 4:3, 18px corners; a Premier place's
 *   └────────────────────┘   white pill 10px in
 *   Name                     17px bold, one line
 *   $ · Taco restaurant      three grey 14px lines (PlaceGridFacts)
 *   2 km · ★ 4.7 (8.9K)
 *   Open · until 03:30       Open green, Closed red
 *   (●●●) Ana and 7…         the like bar, when someone liked it (MESITA-5226)
 *   ( Reserve )( Discounts ) 44px pills, 8px apart, each opens /app; one the
 *   (  ♡ Like )(  ⇪ Share  ) place does not offer is grey and disabled
 *
 * The four buttons sit at the card's foot, so they line up across a row
 * whatever the facts above them (Pato: "the two buttons always sit in the
 * same spot"). Like opens /app (the web cannot like); Share sends the
 * place's link (CardActions). A Google-only row has no profile: it draws no
 * Like · Share and both offer cells grey.
 *
 * `wide`: the only place in the answer. Photo beside the facts on a wide
 * centre and a larger name.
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
    </div>
  );

  return (
    <li
      className={cn(
        "relative flex min-w-0 list-none flex-col gap-3 max-md:hidden",
        wide && "col-span-full @[640px]:grid @[640px]:grid-cols-[3fr_2fr] @[640px]:gap-6",
        selected && "lg:ring-primary rounded-2xl lg:ring-2 lg:ring-offset-4",
      )}
      data-row-card
      data-wide={wide || undefined}
      data-selected={selected || undefined}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {picture}
      <div className={cn("flex min-w-0 flex-1 flex-col gap-3", wide && "@[640px]:py-2")}>
        {open(
          <>
            <p
              className={cn(
                "text-foreground font-bold tracking-tight",
                wide ? "text-2xl leading-tight" : "truncate text-[17px] leading-[1.3]",
              )}
            >
              {place.name}
            </p>
            <PlaceGridFacts place={place} />
          </>,
          cn("flex min-w-0 flex-col gap-[3px] rounded-lg text-left", focus),
        )}
        {likes ? <HomeLikesBar likes={likes} /> : null}
        <div className="mt-auto flex flex-col gap-2" data-row-buttons>
          <PlaceBannerRow
            name={place.name}
            offers={prepay ? offersOf : null}
            reservable={reservable}
            size="grid"
            className="gap-2"
          />
          {google ? null : <CardActions name={place.name} shareUrl={placeShareUrl(place)} size="grid" />}
        </div>
      </div>
    </li>
  );
}
