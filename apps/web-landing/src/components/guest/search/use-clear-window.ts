"use client";

// THE CLEAR WINDOW (split from SearchClient.tsx, MESITA-7024).

import { useLayoutEffect, useRef } from "react";

import {
  getSightFrame,
  setSightFrame,
  writeSightFrameVars,
} from "./sight-frame";

/** The gap the map keeps beside the panel, px. */
const PANEL_GAP = 16;

/** `wide`: what floats over the top is drawn elsewhere on the two sides of
 *  md, so it is found again. */
export function useClearWindow(wide: boolean) {
  // THE CLEAR WINDOW (MESITA-3020): the part of the map nothing covers,
  // measured live into CSS variables, never React state (MESITA-3035). What
  // floats over the map's top (`data-guide-top`: a phone's search field and
  // chips, the city pill and chips from md) covers its top, and from md the
  // panel its left (MESITA-8176). A phone's map ends where the lowered sheet
  // starts, so the sheet covers none of it; a raised one hides the map and
  // moves nothing.
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const root = frame.parentElement ?? frame;
    const over = root.querySelector<HTMLElement>("[data-guide-top]");
    const panel = root.querySelector<HTMLElement>("[data-search-panel]");
    const measure = () => {
      const box = frame.getBoundingClientRect();
      if (box.height <= 0 || box.width <= 0) return;
      const wide = window.matchMedia("(min-width: 48rem)").matches;
      const overBox = over?.getBoundingClientRect();
      const panelBox = panel?.getBoundingClientRect();
      const top =
        overBox && overBox.height > 0
          ? (overBox.bottom - box.top) / box.height
          : 0;
      const left =
        wide && panelBox
          ? (panelBox.right + PANEL_GAP - box.left) / box.width
          : 0;
      if (setSightFrame({ top, bottom: 1, left, right: 1 })) {
        writeSightFrameVars(frame, getSightFrame());
      }
    };
    writeSightFrameVars(frame, getSightFrame());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    for (const el of [over, panel]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);
  return mapFrameRef;
}
