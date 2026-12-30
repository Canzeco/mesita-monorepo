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

export function useClearWindow() {
  // THE CLEAR WINDOW (MESITA-3020): the part of the map nothing covers,
  // measured live into CSS variables, never React state (MESITA-3035). On a
  // phone the list sits under the map, so all of it is clear. From md the
  // panel covers the map's left and the city chips its top (MESITA-8156).
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const root = frame.parentElement ?? frame;
    const chips = root.querySelector<HTMLElement>("[data-search-city-chips]");
    const panel = root.querySelector<HTMLElement>("[data-search-panel]");
    const measure = () => {
      const box = frame.getBoundingClientRect();
      if (box.height <= 0 || box.width <= 0) return;
      const wide = window.matchMedia("(min-width: 48rem)").matches;
      const chipsBox = chips?.getBoundingClientRect();
      const panelBox = panel?.getBoundingClientRect();
      const top =
        wide && chipsBox && chipsBox.height > 0
          ? (chipsBox.bottom - box.top) / box.height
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
    for (const el of [chips, panel]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return mapFrameRef;
}
