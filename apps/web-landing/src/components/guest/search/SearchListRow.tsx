"use client";

import Link from "next/link";
import { SizedImage } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";

import { cardFacts } from "../home/place-card";
import { PlaceOpenLine, PlaceOpenWord } from "../home/place-facts";
import { PlaceTags, PriceAndKind } from "../home/place-tags";
import { PremierAdBeacon } from "../home/PremierAdBeacon";
import { SeenBeacon } from "../home/SeenBeacon";
import { isPlainClick } from "./plain-click";
import { isLocated, placeKind } from "./search-pins";

// ONE PLACE IN THE GUIDE'S LIST (MESITA-8156, MESITA-8176): a rounded photo,
// the name, its price and kind, whether it is open, and at the right the
// Premier and Partner tags, one over the other. From md (MESITA-8194) the kind
// is alone under the name, Open or Closed and the price are at the right, and
// the tags are a third line. No button: they are on the place's card on the
// map.
//
// The whole row is one link, the name's, stretched over it, so it opens in a
// new tab and crawlers follow it. On a computer (`selectFirst`) a click
// selects the place and shows its card on the map, and a click on the selected
// row opens it; Enter, any click on a phone, and a place with no point on the
// map open it at once.

/** A row and the loading row: 80px at least, a hairline between; from md no
 *  hairline, and a place's is 76px with a 60px photo (MESITA-8194). */
export const ROW =
  "border-ds-separator relative flex min-h-20 items-center gap-3 border-t py-2 first:border-t-0 md:border-t-0";
export const PLACE_ROW = cn(ROW, "md:min-h-19 md:gap-3.5");
export const ROW_FACE =
  "size-14 shrink-0 overflow-hidden rounded-ds-md md:size-15";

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
  const { kind, price } = cardFacts(place);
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
            sizes="60px"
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
      <span className="text-ds-muted flex min-w-0 flex-1 flex-col text-[13px] leading-[18px] md:text-[14px] md:leading-5">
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
        <PriceAndKind place={place} className="md:hidden" />
        <PlaceOpenLine place={place} className="md:hidden" />
        {kind ? <span className="hidden truncate md:block">{kind}</span> : null}
        <PlaceTags
          premier={premier}
          partner={partner}
          className="mt-1 max-md:hidden"
        />
      </span>
      {/* Level with the name and the kind, whatever is missing or under them. */}
      <span
        className={cn(
          "text-ds-muted hidden shrink-0 flex-col items-end text-[14px] leading-5 md:flex",
          (premier || partner) && "pb-7",
        )}
      >
        <PlaceOpenWord place={place} className="leading-[22px]" />
        <span className="min-h-5">{price}</span>
      </span>
      <PlaceTags
        premier={premier}
        partner={partner}
        className="shrink-0 flex-col items-end md:hidden"
      />
    </li>
  );
}
