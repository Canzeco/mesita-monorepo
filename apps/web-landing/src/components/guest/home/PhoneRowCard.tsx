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
import { CardActions } from "./place-card";
import { cardOfferBoxes, listCardReservable, PlaceBannerRow, PremierPill } from "./offer-button";
import { ROW_INFO, ROW_PAIR, ROW_PHOTO } from "./place-grid-classes";
import { PlaceFactsLines } from "./place-facts";
import { PremierAdBeacon } from "./PremierAdBeacon";
import { HomeLikesBar } from "./HomeLikesBar";

/**
 * ONE PLACE ON HOME BELOW md (MESITA-6485: the phone width copies the app; from md
 * up, PlaceRowCard's photo-on-top grid card shows instead). The phone app's card (MESITA-6436; imported from the old
 * guest web's PlaceRowCard, MESITA-3662, and checked against
 * apps/mobile discovery/components/place-card.tsx, which wins):
 *
 *   ┌─────────┐ ┌──────────────────┐
 *   │ [Promo] │ │ Name              │  16px, up to two lines
 *   │  photo  │ │ $ · Tacos         │
 *   │         │ │ ➤ 0.4 km · ★ 4.7  │
 *   │         │ │ ◷ Open · until 3  │
 *   │         │ │ (●●●) Ana and 7…  │  the like bar, when someone liked it
 *   │         │ │[Reserve|Buy Cred.]│  📱 each: opens /app
 *   │         │ │[♡ Like 📱][Share] │
 *   └─────────┘ └──────────────────┘
 *
 * The photo and the info box open the place (/place/<slug>, J5). Like,
 * Reserve and Buy Credits wear the small phone mark and open /app; Share is
 * the web's own. Reserve and the credits button are ALWAYS drawn, in the same
 * spot on every row (MESITA-6629, Pato: "if no reserve nor credits, put that
 * button disabled"): one the place does not offer is grey, disabled and
 * aria-disabled, never hidden. A Google-only row has no profile yet: both
 * are grey and its card opens /app, where Add lives.
 */
export function PhoneRowCard({
  place,
  ad = false,
  likesBar = false,
  always = false,
}: {
  place: Place;
  /** The row sits in an ad slot (MESITA-4454, H4): its id is in the rank's
   *  `adIds`. A Premier place in an organic slot wears its seal only. */
  ad?: boolean;
  /** Home's ranked rows (MESITA-5226): the like bar when someone liked it. */
  likesBar?: boolean;
  /** Shown at every width: the map's places beside the map (MESITA-6496). */
  always?: boolean;
}) {
  const t = useT();
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offersOf = google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  const prepay = !google && cardOfferBoxes(offersOf).length > 0;
  // SOCIAL PROOF ON TOP, ALWAYS (MESITA-5348): over Reserve | Buy Credits.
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
  // same three columns: Home's feed in the centre, the place on the right.
  const Anchor = pathname === "/" ? "a" : Link;
  const open = (children: ReactNode, className: string, label?: string) => (
    <Anchor href={target} onClick={openCard} aria-label={label} className={className}>
      {children}
    </Anchor>
  );

  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2";

  return (
    <li
      className={cn(ROW_PAIR, "relative", !always && "md:hidden")}
      data-row-card
      data-selected={selected || undefined}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {open(
        <>
          {/* The square is in the flow, so the row is at least this tall;
              the info side may be taller and the picture covers it. */}
          <span aria-hidden className="block aspect-square w-full" />
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="(max-width: 720px) 50vw, 240px"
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
                  placeholder.kind === "emoji" ? "text-4xl" : "text-2xl font-bold tracking-tight",
                )}
                aria-hidden
              >
                {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
              </span>
            </div>
          )}
          {isPremierPlace(place) ? <PremierPill /> : null}
        </>,
        cn(ROW_PHOTO, "block", focus),
        t("home.card.open", { place: place.name }),
      )}

      <div className={ROW_INFO}>
        {/* THE WHOLE BOX OPENS THE PLACE (MESITA-3797): the name's link
            stretches over it; the buttons sit above it on their own. */}
        {open(
          <>
            <p className="line-clamp-2 text-base leading-snug font-semibold tracking-tight">{place.name}</p>
            <PlaceFactsLines place={place} />
          </>,
          cn(
            "flex min-w-0 flex-col gap-0.5 rounded-lg text-left after:absolute after:inset-0 after:rounded-r-[12px] after:content-['']",
            focus,
          ),
        )}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          {likes ? <HomeLikesBar likes={likes} /> : null}
          <PlaceBannerRow
            name={place.name}
            offers={prepay ? offersOf : null}
            reservable={reservable}
            className="pointer-events-auto gap-2"
          />
          {google ? null : (
            <div className="pointer-events-auto">
              <CardActions name={place.name} shareUrl={placeShareUrl(place)} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
