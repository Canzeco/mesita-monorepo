"use client";

import { CalendarCheck, X } from "lucide-react";
import Link from "next/link";
import { SizedImage } from "@mesita/place-profile";
import { bonusPctWords } from "@mesita/place-profile/lib/offers";
import { isReservable } from "@mesita/place-profile/lib/place-profile-actions";

import { useT } from "@/i18n/useT";
import type { Place } from "@/lib/api/places";
import { appBuyHref } from "@/lib/app-site";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { useCapabilities } from "@/lib/use-capabilities";
import { cn } from "@/lib/utils";

import { openAppDialog } from "../app/open-app-dialogs";
import { PlaceOpenLine } from "../home/place-facts";
import { PlaceTags, PriceAndKind } from "../home/place-tags";
import { placeKind } from "./search-pins";

// THE SELECTED PLACE, ON THE MAP (MESITA-8176): its photo and name open the
// place; under them the two things to do. Reserve asks for the app, and only
// where the place takes bookings; Prepay leaves for that place's vouchers at
// app.mesita.ai, and only where it is a Partner, with its own bonus beside
// the word. The web sells nothing. SearchMapCard.tsx puts it by the pin.

const BUTTON =
  "flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-[15px] leading-5 font-semibold whitespace-nowrap transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2";

export function MapPlaceCard({
  place,
  onClose,
}: {
  place: Place;
  onClose: () => void;
}) {
  const t = useT();
  const { premier, partner, pct } = placeKind(place, useCapabilities());
  const reserves = isReservable(place);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const bonus = bonusPctWords(pct);
  const prepay = t("guest.search.prepay");
  return (
    <article
      aria-label={place.name}
      className="bg-ds-paper shadow-ds-float rounded-ds-xl relative flex flex-col gap-3 p-3"
      data-map-card={place.id}
    >
      <div className="relative flex gap-3">
        <span
          aria-hidden
          className="bg-ds-fill rounded-ds-md relative size-[88px] shrink-0 overflow-hidden md:size-[104px]"
        >
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="104px"
              className="object-cover"
            />
          ) : (
            <span className="text-ds-ink flex size-full items-center justify-center text-[32px] leading-none font-semibold select-none">
              {placeholder.kind === "emoji"
                ? placeholder.emoji
                : placeholder.text}
            </span>
          )}
        </span>
        <span className="text-ds-muted flex min-w-0 flex-1 flex-col text-[13px] leading-[18px]">
          {/* The name's link covers the photo and the facts. */}
          <Link
            href={placeHref(place.slug || place.id)}
            scroll={false}
            onClick={() => {
              if (place.ad === true) notePremierAd(place.id, "tap");
            }}
            className="text-ds-ink focus-visible:after:ring-ds-ink after:rounded-ds-md mr-9 truncate text-[17px] leading-6 font-bold outline-none after:absolute after:inset-0 focus-visible:after:ring-2"
          >
            {place.name}
          </Link>
          <PriceAndKind place={place} className="mr-6" />
          <PlaceOpenLine place={place} />
          <PlaceTags
            premier={premier}
            partner={partner}
            className="mt-1.5 flex-wrap"
          />
        </span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("guest.search.closeCard")}
        className="text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink absolute top-1 right-1 flex size-11 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <X aria-hidden className="size-[18px]" strokeWidth={2.4} />
      </button>
      {reserves || partner ? (
        <div className="flex gap-2">
          {reserves ? (
            <button
              type="button"
              onClick={() => openAppDialog("reserve", place.name)}
              aria-label={t("home.card.reserveInApp", { place: place.name })}
              className={cn(BUTTON, "bg-ds-ink text-ds-on-dark")}
            >
              <CalendarCheck
                aria-hidden
                className="size-4"
                strokeWidth={2.25}
              />
              {t("common.label.reserve")}
            </button>
          ) : null}
          {partner ? (
            <a
              href={appBuyHref(place.id)}
              aria-label={t("home.card.creditsInApp", {
                words: `${prepay} ${bonus}`,
                place: place.name,
              })}
              className={cn(
                BUTTON,
                "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)",
              )}
              data-prepay
            >
              {prepay}
              <span className="bg-ds-paper text-ds-buy-credits-ink rounded-full px-2 text-[13px] leading-6 font-bold">
                {bonus}
              </span>
            </a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
