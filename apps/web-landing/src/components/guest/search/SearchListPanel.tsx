"use client";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { AddPlaceButton } from "./AddPlaceButton";
import { HomeAddPlaceRow } from "../home/HomeAddPlaceRow";
import { PhoneRowCard } from "../home/PhoneRowCard";
import { RowFallback } from "../home/DiscoverFallback";
import { ROW_COLUMN } from "../home/place-grid-classes";

// THE MAP'S PLACES, FROM md (MESITA-6496, Pato 2026-12-09: "use this design",
// "map's places"): under the bar and the chips in the left column, the places
// the map loaded as the phone's rows, one under another (the photo box left,
// the info box right with Reserve and Buy Credits when the place has them,
// Like · Share). The open place is outlined. The phone keeps the rail.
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
      className="scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto"
      aria-busy={loading}
      data-search-list
    >
      <p className="text-muted-foreground px-4 pt-2 text-[13px]">
        {t("guest.search.listTitle")}
      </p>
      {firstLoad ? (
        <RowFallback column />
      ) : places.length === 0 ? (
        <div className="p-4">
          <AddPlaceButton empty={!failed} filterLabel={filterLabel} />
        </div>
      ) : (
        <ul
          role="list"
          className={cn(
            ROW_COLUMN,
            // THE WIDE LIST'S CARDS (MESITA-6504, Pato: "make the buttons
            // bigger here"): the photo keeps a fixed side so a wide panel
            // gives the room to the facts, and every button is 48px.
            "[&_[data-row-card]]:grid-cols-[clamp(120px,36%,176px)_minmax(0,1fr)] [&_[data-tile-actions]>*]:h-12 [&_[data-tile-actions]>*]:text-base [&_[data-tile-bonus]]:h-12 [&_[data-tile-bonus]]:text-base [&_[data-tile-reserve]]:h-12 [&_[data-tile-reserve]]:text-base",
            "pt-2 transition-opacity",
            loading && "opacity-55",
          )}
        >
          {places.map((place) => (
            <PhoneRowCard key={place.id} place={place} likesBar always />
          ))}
          {/* The list ends with Add a place (MESITA-6501, the design's
              AddPlaceWide): always one tap away, not only in an empty area. */}
          <HomeAddPlaceRow />
        </ul>
      )}
    </div>
  );
}
