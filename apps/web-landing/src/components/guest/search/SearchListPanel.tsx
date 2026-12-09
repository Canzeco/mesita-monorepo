"use client";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { AddPlaceButton } from "./AddPlaceButton";
import { PlaceRowCard } from "../home/PlaceRowCard";
import { RowFallback } from "../home/DiscoverFallback";
import { ROW_LIST } from "../home/place-grid-classes";

// THE CATALOG, FROM md (MESITA-6489, Pato 2026-12-09: "at the right, show the
// places list in a catalog"): the places the map loaded, in Home's card grid,
// beside the map. The phone keeps the floating rail over the map
// (search-catalog-overlays). A card opens its place, as on Home.
export function SearchListPanel({
  places,
  loading,
  failed,
  filterLabel,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  filterLabel: string | null;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  return (
    <div
      className="scrollbar-thin-dark @container flex min-h-0 flex-1 flex-col overflow-y-auto"
      aria-busy={loading}
      data-search-list
    >
      <p className="text-muted-foreground px-4 pt-4 text-[13px] lg:px-6">{t("guest.search.listTitle")}</p>
      {firstLoad ? (
        <RowFallback />
      ) : places.length === 0 ? (
        <div className="p-4 lg:px-6">
          <AddPlaceButton empty={!failed} filterLabel={filterLabel} />
        </div>
      ) : (
        <ul role="list" className={cn(ROW_LIST, "transition-opacity", loading && "opacity-55")}>
          {places.map((place) => (
            <PlaceRowCard key={place.id} place={place} likesBar />
          ))}
        </ul>
      )}
    </div>
  );
}
