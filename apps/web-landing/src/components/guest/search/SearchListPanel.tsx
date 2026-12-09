"use client";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { AddPlaceButton } from "./AddPlaceButton";
import { RailCard, RailCardSkeleton } from "./SearchRailCard";

// SEARCH'S LIST, FROM md (MESITA-6485, Pato 2026-12-09: "put catalog on the
// left side"): the places the map loaded, one card under another in the
// left column, under the bar and the chips; the map fills the rest. The
// phone keeps the floating rail over the map (search-catalog-overlays).
// A card opens its place; the selected one wears the ring.
export function SearchListPanel({
  places,
  loading,
  failed,
  selectedId,
  filterLabel,
  onOpenPlace,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  selectedId: string | null;
  filterLabel: string | null;
  onOpenPlace: (place: Place) => void;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy={loading} data-search-list>
      <p className="text-muted-foreground px-4 pt-3 pb-1 text-[13px]">{t("guest.search.listTitle")}</p>
      <ul
        role="list"
        className={cn(
          "scrollbar-thin-dark flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-1 pb-4 transition-opacity",
          loading && places.length > 0 && "opacity-55",
        )}
      >
        {firstLoad ? (
          Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="list-none">
              <RailCardSkeleton />
            </li>
          ))
        ) : places.length === 0 ? (
          <li className="list-none">
            <AddPlaceButton empty={!failed} filterLabel={filterLabel} />
          </li>
        ) : (
          places.map((place) => (
            <li key={place.id} className="list-none">
              <RailCard place={place} selected={place.id === selectedId} onOpen={() => onOpenPlace(place)} />
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
