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

// ONE PLACE IN DISCOVER'S PLACES COLUMN. MESITA-6711 (Pato 2026-12-11:
// "current place looks like shit. perhaps display more relevant info"): a
// white card, top to bottom —
// - the photos: up to three side by side (the first twice as wide), 180px;
// - the name, then `kind · $ · ★ 4.7 (8.9K)` (no distance, MESITA-6609);
// - the area and the price range ("Distrito Tec · MX$200–300");
// - Open green or Closed red with the hour;
// - the place's one-line pitch, two lines at most;
// - Reserve · Discounts +X%, 44px (SearchRowButtons `big`).
// The photos, name and lines are one link that selects the place and opens
// it; the buttons never do. The selected place's card wears an ink ring.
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
  const first = cardPhoto(place);
  const photos = [first, ...(place.photos ?? []).filter((p) => p && p !== first)]
    .filter((p): p is string => Boolean(p))
    .slice(0, 3);
  const placeholder = placePlaceholder(place);
  const facts = searchFactLine(place);
  const where = [place.zone, place.price_range].filter(Boolean).join(" · ");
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
        "bg-card flex flex-col overflow-hidden rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-shadow",
        selected && "ring-foreground ring-2",
      )}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-primary flex flex-col outline-none focus-visible:ring-2"
      >
        <span
          className={cn(
            "bg-muted grid h-[180px] gap-0.5",
            photos.length === 3 ? "grid-cols-[2fr_1fr] grid-rows-2" : photos.length === 2 ? "grid-cols-[2fr_1fr]" : "grid-cols-1",
          )}
          aria-hidden
        >
          {photos.length > 0 ? (
            photos.map((src, i) => (
              <span key={src} className={cn("relative block overflow-hidden", i === 0 && photos.length === 3 && "row-span-2")}>
                <SizedImage src={src} size="card" alt="" fill sizes={i === 0 ? "320px" : "160px"} className="object-cover object-center" />
              </span>
            ))
          ) : (
            <span
              className={cn(
                "text-muted-foreground flex items-center justify-center leading-none select-none",
                placeholder.kind === "emoji" ? "text-5xl" : "text-2xl font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1 px-4 pt-3.5 leading-snug">
          <span className="text-foreground line-clamp-1 text-[17px] font-bold">{place.name}</span>
          {facts ? (
            <span className="text-muted-foreground line-clamp-1 text-[13px]" data-row-facts>
              {facts}
            </span>
          ) : null}
          {where ? <span className="text-muted-foreground line-clamp-1 text-[13px]">{where}</span> : null}
          <PlaceOpenLine place={place} className="text-foreground text-[13px]" />
          {place.pitch ? (
            <span className="text-foreground/80 line-clamp-2 text-[13px]" data-row-pitch>
              {place.pitch}
            </span>
          ) : null}
        </span>
      </Anchor>
      <SearchRowButtons place={place} big className="px-4 pt-3 pb-4" />
    </li>
  );
}
