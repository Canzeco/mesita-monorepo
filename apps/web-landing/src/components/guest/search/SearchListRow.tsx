"use client";

import Link from "next/link";
import { SizedImage } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";

import { PlaceOpenLine } from "../home/place-facts";
import { PlaceTags, PriceAndKind } from "../home/place-tags";
import { PremierAdBeacon } from "../home/PremierAdBeacon";
import { SeenBeacon } from "../home/SeenBeacon";
import { isPlainClick } from "./plain-click";
import { isLocated, placeKind } from "./search-pins";

// ONE PLACE IN THE GUIDE'S LIST (MESITA-8156, MESITA-8176): a rounded photo,
// the name, its price and kind, whether it is open, and at the right the
// Premier and Partner tags, one over the other. No button: they are on the
// place's card on the map.
//
// The whole row is one link, the name's, stretched over it, so it opens in a
// new tab and crawlers follow it. On a computer (`selectFirst`) a click
// selects the place and shows its card on the map, and a click on the selected
// row opens it; Enter, any click on a phone, and a place with no point on the
// map open it at once.

/** A row and the loading row: 80px at least, a hairline between; a place's is
 *  88px with a 64px photo in the panel (MESITA-8193). */
export const ROW =
  "border-ds-separator relative flex min-h-20 items-center gap-3 border-t py-2 first:border-t-0";
export const PLACE_ROW = cn(ROW, "md:min-h-22 md:gap-3.5");
export const ROW_FACE =
  "size-14 shrink-0 overflow-hidden rounded-ds-md md:size-16";

export function SearchListRow({
  place,
  selected,
  selectFirst,
  onSelect,
}: {
  place: Place;
  selected: boolean;
  selectFirst: boolean;
  onSelect: (place: Place) => void;
}) {
  const { premier, partner } = placeKind(place);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  // An ad slot (MESITA-4454): consumer-places-list marks it `ad: true`.
  const ad = place.ad === true;
  return (
    <li
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(
        PLACE_ROW,
        selected &&
          "before:border-ds-ink before:rounded-ds-lg before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:border-2",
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
            sizes="64px"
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
      <span className="text-ds-muted flex min-w-0 flex-1 flex-col text-[13px] leading-[18px]">
        {/* A soft navigation: the @place slot intercepts it and the place
            opens over the Guide, which stays mounted (MESITA-7302). */}
        <Link
          href={placeHref(place.slug || place.id)}
          onClick={(e) => {
            const first = selectFirst && !selected && isLocated(place);
            // A new tab or window is the browser's own; `detail` is 0 when
            // the key, not the pointer, pressed it.
            const opens = !first || !isPlainClick(e) || e.detail === 0;
            if (opens && ad) notePremierAd(place.id, "tap");
            if (!first || !isPlainClick(e)) return;
            if (!opens) e.preventDefault();
            onSelect(place);
          }}
          aria-current={selected ? "true" : undefined}
          className="text-ds-ink focus-visible:after:ring-ds-ink after:rounded-ds-lg truncate text-[17px] leading-[22px] font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-2"
        >
          {place.name}
        </Link>
        <PriceAndKind place={place} />
        <PlaceOpenLine place={place} />
      </span>
      <PlaceTags
        premier={premier}
        partner={partner}
        className="shrink-0 flex-col items-end"
      />
    </li>
  );
}
