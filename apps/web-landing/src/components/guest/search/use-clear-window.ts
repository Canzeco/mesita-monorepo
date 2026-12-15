"use client";

// THE CLEAR WINDOW (split from SearchClient.tsx, MESITA-7024).

import { useLayoutEffect, useRef } from "react";

import {
  getSightFrame,
  setSightFrame,
  writeSightFrameVars,
} from "./sight-frame";

export function useClearWindow(searchMode: boolean, catalogLoading: boolean) {
  // THE CLEAR WINDOW (MESITA-3020): the map between the chip row's foot and
  // the card rail's top, measured live into CSS variables, never React state
  // (MESITA-3035).
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  const clearInsetsRef = useRef<{ top: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const measure = () => {
      const box = frame.getBoundingClientRect();
      if (box.height <= 0) return;
      const last = clearInsetsRef.current;
      const root = frame.parentElement ?? frame;
      // DISCOVER (MESITA-6686): on every width the bar row covers the map's
      // top and the carousel its foot.
      // From md the city chips sit under the bar: the top edge is theirs.
      const chips = root.querySelector<HTMLElement>("[data-search-city-chips]");
      const barRow =
        chips && chips.getBoundingClientRect().height > 0
          ? chips
          : root.querySelector<HTMLElement>("[data-search-bar-row]");
      const barBox = barRow?.getBoundingClientRect();
      const top =
        barBox && barBox.height > 0
          ? barBox.bottom - box.top
          : (last?.top ?? 0);
      // From md the places sit in the column beside the map: no carousel.
      const wideNow = window.matchMedia("(min-width: 48rem)").matches;
      const rail = wideNow
        ? null
        : frame.querySelector<HTMLElement>("[data-search-rail-cards]");
      const railBox = rail?.getBoundingClientRect();
      const bottom = wideNow
        ? 0
        : railBox && railBox.height > 0
          ? box.bottom - railBox.top
          : (last?.bottom ?? 0);
      clearInsetsRef.current = { top, bottom };
      if (
        setSightFrame({
          top: top / box.height,
          bottom: 1 - bottom / box.height,
          left: 0,
          right: 1,
        })
      ) {
        writeSightFrameVars(frame, getSightFrame());
      }
    };
    writeSightFrameVars(frame, getSightFrame());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    for (const sel of ["[data-search-bar-row]", "[data-search-city-chips]", "[data-search-rail-cards]"]) {
      const el = (frame.parentElement ?? frame).querySelector(sel);
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [searchMode, catalogLoading]);
  return mapFrameRef;
}
