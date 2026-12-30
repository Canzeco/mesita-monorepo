"use client";

import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import type { KindFilter } from "./search-pins";
import { ROW, ROW_FACE, SearchListRow } from "./SearchListRow";

// THE GUIDE'S LIST (MESITA-8156): what the view loaded, best first as the
// server ranked it, one row a place (SearchListRow), then the row that asks
// for the place that isn't here. The same list under the search field on a
// phone and in the panel over the map from md. An area with none is one card
// that asks for a place.

/** The pink row at the list's foot: opens the Add page (MESITA-8168). */
function AddYours() {
  const t = useT();
  return (
    <Link
      href="/add"
      className="bg-ds-tint-soft text-ds-ink focus-visible:ring-ds-ink rounded-ds-lg my-3 flex min-h-16 shrink-0 items-center gap-3 py-2.5 pr-4 pl-2.5 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset"
      data-search-add-yours
    >
      <span className="bg-ds-tint text-ds-on-tint flex size-11 shrink-0 items-center justify-center rounded-full">
        <Plus className="size-[22px]" strokeWidth={2.4} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-balance">{t("guest.addYours")}</span>
      <ChevronRight
        className="size-[18px] shrink-0"
        strokeWidth={2.5}
        aria-hidden
      />
    </Link>
  );
}

export function SearchListPanel({
  places,
  loading,
  failed,
  selectedId,
  onSelect,
  kind,
  onShowAll,
  cityName,
  heading,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  selectedId: string | null;
  onSelect: (place: Place) => void;
  /** The quick filter: an empty list under Premier or Partners offers all. */
  kind: KindFilter;
  onShowAll: () => void;
  /** The city the map was sent to, until the visitor moves it. */
  cityName: string | null;
  /** The page's `h1` (MESITA-8167): the city an address names while the map is
   *  on it, in sight; "Mesita Guide" for screen readers otherwise; undefined
   *  when the Guide is only the background of a place's own page. */
  heading: { city: string } | "guide" | undefined;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  return (
    <div
      className="scrollbar-thin-dark relative z-0 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-[env(safe-area-inset-bottom)] md:pb-1"
      aria-busy={loading}
      data-search-list
    >
      {heading === undefined ? null : heading === "guide" ? (
        <h1 className="sr-only">{t("guest.title.discover")}</h1>
      ) : (
        <h1 className="text-ds-ink shrink-0 pt-3 pb-1 text-[17px] leading-[22px] font-bold tracking-[-0.01em] text-balance">
          {t("guest.title.city", heading)}
        </h1>
      )}
      {firstLoad ? (
        <ul role="list" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className={ROW}>
              <Skeleton className={ROW_FACE} />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/5 rounded-(--ds-radius-xs)" />
                <Skeleton className="h-3 w-2/5 rounded-(--ds-radius-xs)" />
              </span>
            </li>
          ))}
        </ul>
      ) : places.length === 0 ? (
        failed ? null : kind !== "all" ? (
          <div className="flex flex-col items-center gap-3 px-2 pt-6 pb-8 text-center">
            <p className="text-ds-muted text-[15px] leading-5">
              {t(`guest.search.kinds.none.${kind}`)}
            </p>
            <button
              type="button"
              onClick={onShowAll}
              className="bg-ds-fill text-ds-ink focus-visible:ring-ds-ink h-11 cursor-pointer rounded-full px-5 text-[15px] font-semibold outline-none focus-visible:ring-2"
            >
              {t("guest.search.kinds.showAll")}
            </button>
          </div>
        ) : (
          <>
            {/* NOTHING HERE: one big card that asks for the place (MESITA-7444,
                Pato 2026-12-18: "make that shit bigger"). */}
            <Link
              href="/add"
              className="focus-visible:ring-primary bg-ds-tint-soft hover:bg-ds-tint-soft mt-2 mb-4 flex shrink-0 flex-col items-center gap-4 rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))] px-4 py-10 text-center transition outline-none focus-visible:ring-2"
              data-search-add-yours
            >
              <span className="bg-ds-tint text-ds-ink flex size-16 items-center justify-center rounded-full">
                <Plus className="size-8" strokeWidth={2.4} aria-hidden />
              </span>
              <span className="text-foreground text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
                {cityName
                  ? t("guest.search.add.nothingIn", { city: cityName })
                  : t("guest.search.add.nothing")}
              </span>
              <span className="bg-ds-tint text-ds-ink flex min-h-12 items-center rounded-full px-5 text-[15px] leading-5 font-bold">
                {t("guest.addYours")}
              </span>
            </Link>
          </>
        )
      ) : (
        <>
          <ul
            role="list"
            aria-label={t("guest.search.listLabel")}
            className={cn("transition-opacity", loading && "opacity-55")}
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
          <AddYours />
        </>
      )}
    </div>
  );
}
