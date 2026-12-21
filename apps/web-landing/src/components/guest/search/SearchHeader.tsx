"use client";

// DISCOVER'S HEADER (MESITA-6686, Pato 2026-12-11: "It must only have
// Searchbar. Location to transport to city (map) MAP VIEW Carrousel below"):
// on every width it floats over the map's top, the search field and the city
// button in one row. The family chips, Menu and locate are gone. Memo, the
// chat, is the black pill at the bar's right (MESITA-7170).

import { Children, useEffect, type ReactNode } from "react";
import { clearMapFamilies, useMapFilters } from "@/lib/use-map-filters";
import { cn } from "@/lib/utils";
import { SEARCH_BAR } from "./header-classes";

export function SearchHeader({
  bar,
  memo,
  city,
  chips,
  under,
  children,
}: {
  /** The query field. */
  bar: ReactNode;
  /** Memo's button, at the bar's right on every width (MESITA-7170). */
  memo?: ReactNode;
  /** The city button, at the bar's right, below md. Since MESITA-6847 the
   *  phone's Mesita header holds it, so Discover passes none. */
  city?: ReactNode;
  /** A second bar under the query field: Create a place (MESITA-6882). */
  under?: ReactNode;
  /** The city chips under the bar, from md (MESITA-6690). */
  chips?: ReactNode;
  /** Under the bar: its results, the load error. */
  children?: ReactNode;
}) {
  // No chip is left to clear a family, so a filter kept in sessionStorage
  // from before is dropped: Discover shows every place.
  const filtered = useMapFilters().familyKeys.length > 0;
  useEffect(() => {
    if (filtered) clearMapFamilies();
  }, [filtered]);
  // `children` can be a list of `false`s while nothing is querying: draw the
  // wrapper only when something renders, or it eats the map's touches.
  const hasOver = Children.toArray(children).length > 0;
  return (
    // pointer-events-none on the overlay, back on for each control: the gaps
    // are the map's.
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2 p-3 md:p-5"
      data-search-header
    >
      <div
        className="flex min-w-0 items-stretch gap-2 md:gap-3 [&>*]:pointer-events-auto"
        data-search-bar-row
      >
        <div
          className={cn(
            SEARCH_BAR,
            "md:bg-card md:shadow-ds-card md:rounded-ds-md flex-1 md:h-12 md:border md:border-black/10",
          )}
        >
          <div className="flex min-w-0 flex-1 pr-1 pl-4">{bar}</div>
        </div>
        {memo}
        {city ? <div className="contents md:hidden">{city}</div> : null}
      </div>
      {under ? (
        <div className="flex min-w-0 [&>*]:pointer-events-auto [&>*]:flex-1">
          {under}
        </div>
      ) : null}
      {chips ? (
        <div className="hidden min-w-0 md:block [&>*]:pointer-events-auto">
          {chips}
        </div>
      ) : null}
      {hasOver ? (
        <div
          className="pointer-events-auto flex w-full flex-col gap-2 md:max-w-[30rem]"
          data-search-over-map
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
