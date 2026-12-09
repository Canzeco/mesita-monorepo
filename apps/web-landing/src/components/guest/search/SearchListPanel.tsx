"use client";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import { SearchListRow } from "./SearchListRow";

// THE MAP'S PLACES, FROM md (MESITA-6496, Pato 2026-12-09: "map's places";
// the canvas's look since MESITA-6506: "the left … looks far better"): under
// the bar and the chips in the left panel, a small-caps label, then the
// places the map loaded as quiet rows (SearchListRow). An area with none
// says so in one muted line; Add a place is pinned under the list
// (SearchClient). The phone keeps the rail.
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
      className="scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto px-5"
      aria-busy={loading}
      data-search-list
    >
      <p className="text-muted-foreground pt-4 pb-2 text-[13px] font-semibold tracking-[0.04em] uppercase">
        {t("guest.search.listTitle")}
      </p>
      {firstLoad ? (
        <ul role="list" aria-hidden className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="border-border flex gap-3.5 rounded-[20px] border p-2.5">
              <Skeleton className="h-[104px] w-[104px] shrink-0 rounded-[14px]" />
              <span className="flex flex-1 flex-col gap-2 py-1.5">
                <Skeleton className="h-4 w-3/4 rounded" />
                <Skeleton className="h-3.5 w-1/2 rounded" />
                <Skeleton className="h-3.5 w-2/3 rounded" />
              </span>
            </li>
          ))}
        </ul>
      ) : places.length === 0 ? (
        failed ? null : (
          <p className="text-muted-foreground py-6 text-[15px]">
            {filterLabel
              ? t("guest.search.add.nothingFor", { family: filterLabel })
              : t("guest.search.add.nothing")}
          </p>
        )
      ) : (
        <ul
          role="list"
          className={cn(
            "flex flex-col gap-2 pb-2 transition-opacity",
            loading && "opacity-55",
          )}
        >
          {places.map((place) => (
            <SearchListRow key={place.id} place={place} />
          ))}
        </ul>
      )}
    </div>
  );
}
