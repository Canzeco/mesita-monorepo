"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SizedImage } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { cn } from "@/lib/utils";

import { PlaceOpenLine, placeFactLine } from "../home/place-facts";
import { SearchRowButtons } from "./SearchRowButtons";

/** A Search row's grey line, NO DISTANCE (MESITA-6609, Pato 2026-12-10: "en
 *  mapa no tienen que tener distancia"): Home's one board formatter with the
 *  distance left out, `kind · $ · ★ 4.7 (8.9K)`. The map already says
 *  where the place is. */
export function searchFactLine(place: Place): string | null {
  return placeFactLine({ ...place, distance_km: null });
}

// ONE PLACE IN DISCOVER'S PLACES COLUMN (MESITA-6690, the design canvas's
// board A4, Pato 2026-12-11: "maybe 50% wide image, 50% wide info"): a white
// card, the photo filling its left half top to bottom, the info in the right
// half: the name, the grey line (kind · $ · ★ 4.7 (8.9K), no distance), Open
// green or Closed red with the hour, the address (MESITA-6706, Pato: "more
// details of the place"), then Reserve · Discounts (SearchRowButtons). The photo, name and facts are one
// link that selects the place and opens it; the buttons never do. The
// selected place's card wears an ink ring; the selection is the map's, so a
// pin tap rings its card.
export function SearchListRow({
  place,
  selected,
  onSelect,
}: {
  place: Place;
  selected: boolean;
  onSelect: (place: Place) => void;
}) {
  const pathname = usePathname() ?? "";
  const target = placeHref(place.slug || place.id);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const facts = searchFactLine(place);
  // FROM `/` A ROW IS A PLAIN LINK (MESITA-6437, as PhoneRowCard): `/` is
  // drawn outside the (guest) group, so a soft navigation would open the
  // place with an empty page behind it.
  const Anchor = pathname === "/" ? "a" : Link;
  return (
    <li
      data-row-card
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(
        "bg-card grid grid-cols-[5fr_6fr] overflow-hidden rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-shadow",
        selected && "ring-foreground ring-2",
      )}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        aria-label={place.name}
        tabIndex={-1}
        className="bg-muted relative block min-h-[190px] outline-none"
      >
        {photo ? (
          <SizedImage
            src={photo}
            size="card"
            alt=""
            fill
            sizes="240px"
            className="object-cover object-center"
          />
        ) : (
          <span
            aria-hidden
            className={cn(
              "text-muted-foreground absolute inset-0 flex items-center justify-center leading-none select-none",
              placeholder.kind === "emoji" ? "text-4xl" : "text-xl font-bold tracking-tight",
            )}
          >
            {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
          </span>
        )}
      </Anchor>
      <div className="flex min-w-0 flex-col gap-1 p-3.5">
        <Anchor
          href={target}
          onClick={() => onSelect(place)}
          className="focus-visible:ring-primary flex min-w-0 flex-col gap-1 rounded-md leading-snug outline-none focus-visible:ring-2"
        >
          <span className="text-foreground line-clamp-2 text-base font-bold">{place.name}</span>
          {facts ? (
            <span className="text-muted-foreground line-clamp-2 text-[13px]" data-row-facts>
              {facts}
            </span>
          ) : null}
          <PlaceOpenLine place={place} className="text-foreground text-[13px]" />
          {place.address ? (
            <span className="text-muted-foreground line-clamp-2 text-[13px]" data-row-address>
              {place.address}
            </span>
          ) : null}
        </Anchor>
        <SearchRowButtons place={place} className="mt-auto pt-2.5" />
      </div>
    </li>
  );
}
