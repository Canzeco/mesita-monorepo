"use client";

import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import type { KindFilter } from "./search-pins";
import { PLACE_ROW, ROW_FACE, SearchListRow } from "./SearchListRow";

// THE GUIDE'S LIST (MESITA-8156): what the view loaded, best first as the
// server ranked it, one row a place (SearchListRow), then the row that asks
// for the place that isn't here. The same list in a phone's sheet and in the
// panel over the map from md. An area with none is one card that asks for a
// place; a filter with none offers all.

/** ADD A PLACE, the panel's foot from md (MESITA-8193): always in sight, under
 *  the list. Not in a window too short for a list (a phone on its side). */
export function PanelAddPlace() {
  const t = useT();
  return (
    <Link
      href="/add"
      className="border-ds-separator text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink hidden h-[60px] shrink-0 items-center justify-center gap-2 border-t px-5 text-[16px] leading-[22px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset md:[@media(min-height:500px)]:flex"
      data-panel-add
    >
      <Plus
        className="text-ds-pink-700 size-5 shrink-0"
        strokeWidth={2.5}
        aria-hidden
      />
      {t("guest.title.create")}
    </Link>
  );
}

/** The pink row at the end of a phone's list: opens the Add page
 *  (MESITA-8168). */
function AddYours() {
  const t = useT();
  return (
    <Link
      href="/add"
      className="bg-ds-tint-soft text-ds-ink focus-visible:ring-ds-ink rounded-ds-lg my-3 flex min-h-16 shrink-0 items-center gap-3 py-2.5 pr-4 pl-2.5 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset md:hidden"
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
  wide,
  loading,
  failed,
  selectedId,
  selectFirst,
  scrolls,
  onSelect,
  kind,
  family,
  onShowAll,
  cityName,
  heading,
}: {
  places: Place[];
  wide: boolean;
  loading: boolean;
  failed: boolean;
  selectedId: string | null;
  /** A click on a row shows it on the map first (a computer). */
  selectFirst: boolean;
  /** A phone's lowered sheet does not scroll. */
  scrolls: boolean;
  onSelect: (place: Place) => void;
  /** The filters on: an empty list under one offers all. */
  kind: KindFilter;
  family: boolean;
  onShowAll: () => void;
  /** The city the map was sent to, until the visitor moves it. */
  cityName: string | null;
  /** The page's `h1` (MESITA-8167): the city an address names while the map is
   *  on it, in sight on a phone (from md the search bar names the city, so it
   *  is for screen readers); "Mesita Guide" for screen readers otherwise; undefined
   *  when the Guide is only the background of a place's own page. */
  heading: { city: string } | "guide" | undefined;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  // The big row from md: the selected place, else the first one.
  const openId = places.some((p) => p.id === selectedId) ? selectedId : null;
  const none = family ? "filters" : kind === "all" ? null : kind;
  return (
    <div
      className={cn(
        "scrollbar-thin-dark relative z-0 flex min-h-0 flex-1 flex-col overscroll-contain px-4 pb-[env(safe-area-inset-bottom)] md:px-0 md:pb-0",
        scrolls ? "overflow-y-auto" : "overflow-hidden",
      )}
      aria-busy={loading}
      data-search-list
    >
      {heading === undefined ? null : heading === "guide" ? (
        <h1 className="sr-only">{t("guest.title.discover")}</h1>
      ) : (
        <h1 className="text-ds-ink shrink-0 pt-3 pb-1 text-[17px] leading-[22px] font-bold tracking-[-0.01em] text-balance md:sr-only">
          {t("guest.title.city", heading)}
        </h1>
      )}
      {firstLoad ? (
        <ul role="list" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className={PLACE_ROW}>
              <Skeleton className={ROW_FACE} />
              <span className="flex flex-1 flex-col gap-2 md:pr-5">
                <Skeleton className="h-4 w-3/5 rounded-(--ds-radius-xs)" />
                <Skeleton className="h-3 w-2/5 rounded-(--ds-radius-xs)" />
              </span>
            </li>
          ))}
        </ul>
      ) : places.length === 0 ? (
        failed ? null : none ? (
          <div className="flex flex-col items-center gap-3 px-2 pt-6 pb-8 text-center">
            <p className="text-ds-muted text-[15px] leading-5">
              {t(`guest.search.kinds.none.${none}`)}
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
              className="focus-visible:ring-primary bg-ds-tint-soft hover:bg-ds-tint-soft mt-2 mb-4 flex shrink-0 flex-col items-center gap-4 rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))] px-4 py-10 text-center transition outline-none focus-visible:ring-2 md:mx-5 md:mt-5 lg:mx-8"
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
            {places.map((place, i) => (
              <SearchListRow
                key={place.id}
                place={place}
                wide={wide}
                selected={place.id === selectedId}
                open={openId ? place.id === openId : i === 0}
                selectFirst={selectFirst}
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
