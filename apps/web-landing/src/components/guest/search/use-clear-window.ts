"use client";

// THE CLEAR WINDOW (split from SearchClient.tsx, MESITA-7024).

import { useLayoutEffect, useRef } from "react";

import {
  getSightFrame,
  setSightFrame,
  writeSightFrameVars,
} from "./sight-frame";

/** `wide`: what floats over the top is drawn elsewhere on the two sides of
 *  md, so it is found again. */
export function useClearWindow(wide: boolean) {
  // THE CLEAR WINDOW (MESITA-3020): the part of the map nothing covers,
  // measured live into CSS variables, never React state (MESITA-3035). What
  // floats over the map's top (`data-guide-top`: a phone's search field and
  // chips, the chips from md) covers its top. From md the map starts at the
  // panel's edge (MESITA-8193), so nothing covers its sides. A phone's map ends where the lowered sheet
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
