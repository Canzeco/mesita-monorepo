"use client";

// THE CLEAR WINDOW (split from SearchClient.tsx, MESITA-7024).

import { useLayoutEffect, useRef } from "react";

import {
  getSightFrame,
  setSightFrame,
  writeSightFrameVars,
} from "./sight-frame";

/** `wide`: only a phone's map has something over its top, so it is found again
 *  when the window crosses md. */
export function useClearWindow(wide: boolean) {
  // THE CLEAR WINDOW (MESITA-3020): the part of the map nothing covers,
  // measured live into CSS variables, never React state (MESITA-3035). What
  // floats over a phone's map (`data-guide-top`: the search field and the
  // chips) covers its top. From md nothing does: the map starts at the panel's
  // edge (MESITA-8193) and the filters are in the panel (MESITA-8194). A phone's map ends where the lowered sheet
  // starts, so the sheet covers none of it; a raised one hides the map and
  // moves nothing.
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const root = frame.parentElement ?? frame;
    const over = root.querySelector<HTMLElement>("[data-guide-top]");
    const measure = () => {
      const box = frame.getBoundingClientRect();
      if (box.height <= 0 || box.width <= 0) return;
      const overBox = over?.getBoundingClientRect();
      const top =
        overBox && overBox.height > 0
          ? (overBox.bottom - box.top) / box.height
          : 0;
      if (setSightFrame({ top, bottom: 1 })) {
        writeSightFrameVars(frame, getSightFrame());
      }
    };
    writeSightFrameVars(frame, getSightFrame());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    if (over) ro.observe(over);
    return () => ro.disconnect();
  }, [wide]);
  return mapFrameRef;
}
