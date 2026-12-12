"use client";

import { Trans } from "react-i18next";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import { NUMBERS_H, PHOTO_H, ROW_GRID, SearchListRow, STEP_GAP, STEP_PAD } from "./SearchListRow";
import { SearchRowButtonsSkeleton } from "./SearchRowButtons";

// DISCOVER'S PLACES COLUMN, FROM md (MESITA-6690, the canvas's board A4):
// a 480px column at the map's right, light grey. A count line first, "48
// places on the map": what the view loaded, never a total (the answer is
// capped by the operator, MESITA-6431). Then the places as cards
// (SearchListRow), 16px apart; the selected pin's card is ringed; the
// column never scrolls by itself (MESITA-6801). An area with none says so in one muted line. The phone keeps
// the carousel.

/** The count line: 14 / 20 / 6 with the scroller's 10px sides. */
const COUNT_LINE = "text-muted-foreground px-1 pt-5 pb-3 text-sm leading-5";

export function SearchListPanel({
  places,
  loading,
  failed,
  filterLabel,
  selectedId,
  onSelect,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  filterLabel: string | null;
  selectedId: string | null;
  onSelect: (place: Place) => void;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  return (
    <div
      className="scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto px-4"
      aria-busy={loading}
      data-search-list
    >
      {firstLoad ? (
        <>
          {/* The count line's own height while it loads, so nothing shifts. */}
          <div aria-hidden className={cn(COUNT_LINE, "flex items-center")}>
            <Skeleton className="h-3.5 w-32 rounded" />
          </div>
          <ul role="list" aria-hidden className="flex flex-col gap-4 pb-4">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className={cn("bg-card flex flex-col rounded-[20px] border border-[#ebebeb]", STEP_PAD, STEP_GAP)}>
                <span className={ROW_GRID}>
                  <Skeleton className={cn("rounded-xl", PHOTO_H)} />
                  <span className="col-span-2 flex flex-col gap-2">
                    <Skeleton className="h-5 w-3/4 rounded" />
                    <Skeleton className="h-4 w-1/2 rounded" />
                    <Skeleton className="h-4 w-2/3 rounded" />
                    <Skeleton className="h-4 w-1/3 rounded" />
                  </span>
                </span>
                <Skeleton className={cn("rounded-xl", NUMBERS_H)} />
                <SearchRowButtonsSkeleton big />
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
              "flex flex-col gap-4 pb-4 transition-opacity",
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
