"use client";

// THE RAIL'S PAGER (split from SearchClient.tsx, MESITA-7206): the phone's
// carousel of place cards over the map's foot. Which card is selected, which
// page the rail rests on, and how a scroll or a tap moves either.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import type { Place } from "@/lib/api/places";

import {
  RAIL_LEAD_PAGES,
  RAIL_PAGE_SIZE,
  railPageWidth,
} from "./search-catalog-overlays";
import {
  defaultRailSelection,
  railCenterIndex,
  shouldCenterRailCard,
} from "./search-utils";

export function useRailPager({
  catalog,
  selectedId,
  setSelectedId,
  searchMode,
  centerOnSelect: centerOnSelectRef,
  arrivedRef,
}: {
  catalog: Place[];
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  searchMode: boolean;
  /** A tap picked the card, so centre it even when the pager still names it. */
  centerOnSelect: MutableRefObject<boolean>;
  /** The pin the camera last FLEW to on a second tap (MESITA-2488). */
  arrivedRef: MutableRefObject<string | null>;
}) {
  const railRefs = useRef(new Map<string, HTMLElement | null>());
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  // 0-based position of the card nearest the rail's scroll start.
  const [railIndex, setRailIndex] = useState(0);

  // The centre page is selected before a tap or flick writes state.
  const railSelectedId = defaultRailSelection(
    catalog.map((p) => p.id),
    selectedId,
  );

  const handleRailScroll = () => {
    const el = railScrollRef.current;
    if (!el || catalog.length === 0) return;
    const page = railPageWidth(el.clientWidth);
    if (page <= 0) return;
    // The Add card is scroll page 0 (MESITA-2886): place page n is scroll page n + 1.
    const placePages = Math.ceil(catalog.length / RAIL_PAGE_SIZE);
    const scrolled = railCenterIndex(
      el.scrollLeft,
      page,
      placePages + RAIL_LEAD_PAGES,
    );
    if (scrolled < RAIL_LEAD_PAGES) return;
    const next = scrolled - RAIL_LEAD_PAGES;
    setRailIndex(next);
    const first = next * RAIL_PAGE_SIZE;
    const onPage = catalog.slice(first, first + RAIL_PAGE_SIZE);
    if (onPage.some((p) => p.id === railSelectedId)) return;
    const id = onPage[0]?.id;
    // A SCROLL RINGS THE PIN, IT NEVER PANS (MESITA-2440).
    if (id) setSelectedId(id);
  };

  // A fly counts only while its pin stays selected.
  useEffect(() => {
    if (arrivedRef.current !== railSelectedId) arrivedRef.current = null;
  }, [arrivedRef, railSelectedId]);

  // Centre the rail card for the selected place once the rail is on screen.
  useEffect(() => {
    if (!railSelectedId) return;
    const idx = catalog.findIndex((p) => p.id === railSelectedId);
    const pageIdx = idx < 0 ? idx : Math.floor(idx / RAIL_PAGE_SIZE);
    if (!shouldCenterRailCard(pageIdx, railIndex, centerOnSelectRef.current))
      return;
    centerOnSelectRef.current = false;
    railRefs.current.get(railSelectedId)?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [centerOnSelectRef, railSelectedId, catalog, railIndex]);

  // THE RAIL RESTS ON THE SELECTED CARD'S PAGE before paint, on a new set or
  // the rail coming back after the bar.
  const catalogKey = catalog.map((p) => p.id).join("|");
  const railShown = !searchMode && catalog.length > 0;
  useLayoutEffect(() => {
    const el = railScrollRef.current;
    if (!el || !railShown) return;
    const idx = catalog.findIndex((p) => p.id === railSelectedId);
    const page = idx < 0 ? 0 : Math.floor(idx / RAIL_PAGE_SIZE);
    el.scrollLeft = (page + RAIL_LEAD_PAGES) * railPageWidth(el.clientWidth);
    // Only a new set or the rail's return re-rests it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogKey, railShown]);

  return { railRefs, railScrollRef, railSelectedId, handleRailScroll };
}
