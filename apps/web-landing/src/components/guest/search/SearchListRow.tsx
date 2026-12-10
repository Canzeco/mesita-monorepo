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

// ONE PLACE IN THE WIDE LIST (MESITA-6571, the Round 4 board R4Search; the
// buttons since MESITA-6609, which reverses the board's "no buttons in
// rows"): the photo, the name and the facts are one link to the place: a
// 68px photo, the name, a grey line (kind · $ · ★ 4.7 (8.9K), no distance)
// and Open green or Closed red with the hour. Under them the phone app's
// place item buttons (SearchRowButtons): Like · Share, then Reserve ·
// Discounts, a cell the place does not offer grey and not clickable. The
// selected pin's row is filled with the soft grey; the selection is the
// map's, so a pin tap lights its row. A click on the link selects the row's
// place and opens it; the buttons never do.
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
        "flex flex-col gap-2.5 rounded-[14px] p-2.5 transition-colors",
        selected ? "bg-soft" : "hover:bg-soft/60",
      )}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-primary flex items-center gap-3 rounded-[12px] outline-none focus-visible:ring-2"
      >
        <span className="bg-muted relative block h-[68px] w-[68px] shrink-0 overflow-hidden rounded-[12px]">
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="68px"
              className="object-cover object-center"
            />
          ) : (
            <span
              aria-hidden
              className={cn(
                "text-muted-foreground absolute inset-0 flex items-center justify-center leading-none select-none",
                placeholder.kind === "emoji" ? "text-2xl" : "text-base font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-snug">
          <span className="text-foreground truncate text-[15px] font-bold">{place.name}</span>
          {facts ? (
            <span className="text-muted-foreground truncate text-[13px]" data-row-facts>
              {facts}
            </span>
          ) : null}
          <PlaceOpenLine place={place} className="text-foreground text-[13px]" />
        </span>
      </Anchor>
      <SearchRowButtons place={place} />
    </li>
  );
}
