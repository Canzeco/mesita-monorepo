"use client";

import Link from "next/link";
import { SizedImage } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import type { Place } from "@/lib/api/places";
import { appBuyHref } from "@/lib/app-site";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { useCapabilities } from "@/lib/use-capabilities";
import { cn } from "@/lib/utils";

import { cardFacts } from "../home/place-card";
import { PremierAdBeacon } from "../home/PremierAdBeacon";
import { SeenBeacon } from "../home/SeenBeacon";
import { placeKind } from "./search-pins";

// ONE PLACE IN THE GUIDE'S LIST (MESITA-8156, designs/guide-products-about/):
// a round photo, the name, `kind · area`, and, only when the place is one, a
// third line that says so: "Premier" in pink, "Mesita Partner" in green, or
// both, "Premier · Partner", short so it is never cut beside the button. A Partner has Add to Wallet at the right, which leaves
// for that place's vouchers at app.mesita.ai (MESITA-8148): the web sells
// nothing. No Reserve here (Pato, 2026-12-30: "Mesita Guide. Not
// reservations."); the place's page keeps it.
//
// The whole row is one link (the name's, stretched over it) that selects the
// place and opens it; Add to Wallet sits above it. The selected place's row
// is grey.

/** A row and the loading row: 80px at least, a hairline between. */
export const ROW =
  "border-ds-separator relative flex min-h-20 items-center gap-3 border-t py-2 first:border-t-0";
export const ROW_FACE = "size-12 shrink-0 overflow-hidden rounded-full";

export function SearchListRow({
  place,
  selected,
  onSelect,
}: {
  place: Place;
  selected: boolean;
  onSelect: (place: Place) => void;
}) {
  const t = useT();
  const { premier, partner } = placeKind(place, useCapabilities());
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const what = [cardFacts(place).kind, place.zone].filter(Boolean).join(" · ");
  // An ad slot (MESITA-4454): consumer-places-list marks it `ad: true`.
  const ad = place.ad === true;
  return (
    <li
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(
        ROW,
        selected &&
          "before:bg-ds-fill before:absolute before:-inset-x-2 before:inset-y-1 before:-z-10 before:rounded-(--ds-radius-lg)",
      )}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      <SeenBeacon placeId={place.id} source="search" />
      <span aria-hidden className={cn(ROW_FACE, "bg-ds-fill relative")}>
        {photo ? (
          <SizedImage
            src={photo}
            size="thumb"
            alt=""
            fill
            sizes="48px"
            className="object-cover"
          />
        ) : (
          <span className="text-ds-ink flex size-full items-center justify-center text-[20px] leading-none font-semibold select-none">
            {placeholder.kind === "emoji"
              ? placeholder.emoji
              : placeholder.text}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {/* A soft navigation: the @place slot intercepts it and the place
            opens over the Guide, which stays mounted (MESITA-7302). */}
        <Link
          href={placeHref(place.slug || place.id)}
          onClick={() => {
            if (ad) notePremierAd(place.id, "tap");
            onSelect(place);
          }}
          aria-current={selected ? "true" : undefined}
          className="text-ds-ink focus-visible:after:ring-ds-ink truncate text-[17px] leading-[22px] font-semibold outline-none after:absolute after:inset-0 after:rounded-(--ds-radius-lg) focus-visible:after:ring-2"
        >
          {place.name}
        </Link>
        {what ? (
          <span
            className="text-ds-muted truncate text-[13px] leading-[18px]"
            data-row-facts
          >
            {what}
          </span>
        ) : null}
        {premier || partner ? (
          <span
            className="text-ds-muted truncate text-[13px] leading-[18px] font-semibold"
            data-row-kind
          >
            {premier ? (
              <span
                className={selected ? "text-ds-pink-700" : "text-ds-tint-text"}
              >
                {t("home.card.premierTag")}
              </span>
            ) : null}
            {premier && partner ? " · " : null}
            {partner ? (
              <span className="text-ds-status-green-ink">
                {t(
                  premier ? "guest.search.partnerToo" : "guest.search.partner",
                )}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {partner ? (
        <a
          href={appBuyHref(place.id)}
          aria-label={t("home.card.creditsInApp", {
            words: t("guest.search.addToWallet"),
            place: place.name,
          })}
          className="focus-visible:ring-ds-ink relative z-10 flex h-11 shrink-0 items-center rounded-full bg-(--ds-buy-credits) px-3.5 text-[15px] leading-5 font-semibold whitespace-nowrap text-(--ds-on-buy-credits) transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
          data-add-to-wallet
        >
          {t("guest.search.addToWallet")}
        </a>
      ) : null}
    </li>
  );
}
