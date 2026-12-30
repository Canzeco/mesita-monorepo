"use client";

import Link from "next/link";
import { SizedImage } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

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
// From md (Pato, MESITA-8197: "places as laterals fully horizontal width, not
// as different boxes", "they need more info") a row is as wide as the panel,
// its photo touching the edge: the name; the price, kind and zone; what the
// place is for (its families); and at the right, on a wide screen, whether it
// is open and until when, over the tags.
//
// The whole row is one link, the name's, stretched over it, so it opens in a
// new tab and crawlers follow it. On a computer (`selectFirst`) a click
// selects the place and shows its card on the map, and a click on the selected
// row opens it; Enter, any click on a phone, and a place with no point on the
// map open it at once.

/** A row and the loading row: 80px at least, a hairline between; from md 112
 *  and the photo as tall as the row. */
export const PLACE_ROW =
  "border-ds-separator relative flex min-h-20 items-center gap-3 border-t py-2 first:border-t-0 md:min-h-28 md:items-stretch md:gap-4 md:border-t-0 md:border-b md:py-0 min-[87.5rem]:gap-6";
export const ROW_FACE =
  "size-14 shrink-0 overflow-hidden rounded-ds-md md:h-auto md:w-28 md:rounded-none lg:w-40 min-[87.5rem]:w-52";

/** The families a row names, past the first few and the ones that say nothing
 *  its kind does not. */
const FAMILIES_SHOWN = 3;

function rowFamilies(place: Place) {
  const own = new Set(place.family_keys ?? []);
  return FILTERABLE_PLACE_FAMILIES.filter(
    ({ key }) => key !== "restaurants" && own.has(key),
  ).slice(0, FAMILIES_SHOWN);
}

export function SearchListRow({
  place,
  wide,
  selected,
  selectFirst,
  onSelect,
}: {
  place: Place;
  /** From md: a big photo. */
  wide: boolean;
  selected: boolean;
  selectFirst: boolean;
  onSelect: (place: Place) => void;
}) {
  const { premier, partner } = placeKind(place);
  const t = useT();
  const zone = place.zone?.trim() || null;
  const families = rowFamilies(place);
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
          "before:border-ds-ink before:rounded-ds-lg before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:z-10 before:border-2 md:before:inset-x-0 md:before:rounded-none",
      )}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      <SeenBeacon placeId={place.id} source="search" />
      <span aria-hidden className={cn(ROW_FACE, "bg-ds-fill relative")}>
        {photo ? (
          <SizedImage
            src={photo}
            // A stored photo comes in fixed sizes: the small one is plenty for
            // a phone's 56px.
            size={wide ? "card" : "thumb"}
            alt=""
            fill
            sizes="(min-width: 87.5rem) 208px, (min-width: 64rem) 160px, (min-width: 48rem) 112px, 56px"
            className="object-cover"
          />
        ) : (
          <span className="text-ds-ink flex size-full items-center justify-center text-[20px] leading-none font-semibold select-none md:text-[36px]">
            {placeholder.kind === "emoji"
              ? placeholder.emoji
              : placeholder.text}
          </span>
        )}
      </span>
      <span className="text-ds-muted flex min-w-0 flex-1 flex-col text-[13px] leading-[18px] md:justify-center md:py-3 md:pr-5 md:text-[14px] md:leading-5 min-[87.5rem]:pr-0 min-[87.5rem]:text-[15px]">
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
          className="text-ds-ink focus-visible:after:ring-ds-ink after:rounded-ds-lg truncate text-[17px] leading-[22px] font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-2 md:after:z-10 md:after:rounded-none md:focus-visible:after:ring-5 md:focus-visible:after:ring-inset min-[87.5rem]:text-[20px] min-[87.5rem]:leading-[26px]"
        >
          {place.name}
        </Link>
        <PriceAndKind place={place} zone={zone} />
        <PlaceOpenLine place={place} className="min-[87.5rem]:hidden" />
        {families.length > 0 ? (
          <span
            className="mt-1.5 hidden flex-wrap gap-x-3.5 gap-y-0.5 lg:flex"
            data-row-families
          >
            {families.map(({ key, emoji }) => (
              <span key={key} className="text-ds-ink whitespace-nowrap">
                <span aria-hidden className="mr-1.5">
                  {emoji}
                </span>
                {t(`guest.search.families.${key}`)}
              </span>
            ))}
          </span>
        ) : null}
        <PlaceTags
          premier={premier}
          partner={partner}
          className="mt-1.5 max-md:hidden min-[87.5rem]:hidden"
        />
      </span>
      <span className="text-ds-muted hidden shrink-0 flex-col items-end justify-center gap-1.5 pr-8 text-[15px] leading-5 min-[87.5rem]:flex">
        <PlaceOpenLine place={place} />
        <PlaceTags
          premier={premier}
          partner={partner}
          className="flex-col items-end"
        />
      </span>
      <PlaceTags
        premier={premier}
        partner={partner}
        className="shrink-0 flex-col items-end md:hidden"
      />
    </li>
  );
}
