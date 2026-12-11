"use client";

import { useRef } from "react";
import { Trans } from "react-i18next";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import { SearchListRow } from "./SearchListRow";
import { SearchRowButtonsSkeleton } from "./SearchRowButtons";

// THE MAP'S PLACES, FROM md (MESITA-6571, the Round 4 board R4Search): the
// 390px list column under the header block. A count line first, "48 places
// on the map": what the view loaded, never a total (the answer is capped by
// the operator, MESITA-6431). Then the places as rows (SearchListRow), each
// with Like · Share and Reserve · Discounts under it (MESITA-6609);
// the selected pin's row is filled and follows the map. An area with none
// says so in one muted line. The phone keeps the rail.

/** The count line: 14 / 20 / 6 with the scroller's 10px sides. */
const COUNT_LINE = "text-muted-foreground px-2.5 pt-3.5 pb-1.5 text-[13px] leading-5";

export function SearchListPanel({
  places,
  loading,
  failed,
  filterLabel,
  selectedId,
  onSelect,
  onFoldChips,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  filterLabel: string | null;
  selectedId: string | null;
  onSelect: (place: Place) => void;
  /** Scrolling down folds the chips above (true); up, or the top, unfolds them. */
  onFoldChips?: (fold: boolean) => void;
}) {
  const t = useT();
  const lastY = useRef(0);
  const firstLoad = loading && places.length === 0;
  return (
    <div
      className="scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5"
      aria-busy={loading}
      data-search-list
      onScroll={(e) => {
        const y = e.currentTarget.scrollTop;
        const dy = y - lastY.current;
        lastY.current = y;
        if (y <= 8) onFoldChips?.(false);
        else if (dy > 6) onFoldChips?.(true);
        else if (dy < -6) onFoldChips?.(false);
      }}
    >
      {firstLoad ? (
        <>
          {/* The count line's own height while it loads, so nothing shifts. */}
          <div aria-hidden className={cn(COUNT_LINE, "flex items-center")}>
            <Skeleton className="h-3.5 w-32 rounded" />
          </div>
          <ul role="list" aria-hidden className="flex flex-col gap-0.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex flex-col gap-2.5 p-2.5">
                <span className="flex items-center gap-3">
                  <Skeleton className="h-[68px] w-[68px] shrink-0 rounded-[12px]" />
                  <span className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-4 w-3/4 rounded" />
                    <Skeleton className="h-3.5 w-2/3 rounded" />
                    <Skeleton className="h-3.5 w-1/3 rounded" />
                  </span>
                </span>
                <SearchRowButtonsSkeleton />
              </li>
            ))}
          </ul>
        </>
      ) : places.length === 0 ? (
        failed ? null : (
          <p className="text-muted-foreground px-2.5 py-6 text-[15px]">
            {filterLabel
              ? t("guest.search.add.nothingFor", { family: filterLabel })
              : t("guest.search.add.nothing")}
          </p>
        )
      ) : (
        <>
          <p className={COUNT_LINE} data-search-count>
            <Trans
              t={t}
              i18nKey="guest.search.onMap"
              count={places.length}
              values={{ count: places.length }}
              components={{ b: <b className="text-foreground font-bold" /> }}
            />
          </p>
          <ul
            role="list"
            className={cn(
              "flex flex-col gap-0.5 pb-2.5 transition-opacity",
              loading && "opacity-55",
            )}
          >
            {places.map((place) => (
              <SearchListRow
                key={place.id}
                place={place}
                selected={place.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
