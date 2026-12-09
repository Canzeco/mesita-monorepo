"use client";

import { useEffect, useRef } from "react";

import { useT } from "@/i18n/useT";

// THE LEFT COLUMN'S EDGE DRAGS (MESITA-6499, Pato 2026-12-09: "make the
// searchbar wider, maybe 33% … or enable me to grab and drop [the] lateral
// bar"): the column starts 420px wide (MESITA-6506; a third until then); dragging this handle, or
// the arrow keys on it, sets `--search-left` on the grid, held between 320px
// and 60% by the grid's own clamp. The width the guest picks is kept on this
// device.
const KEY = "mesita.search-left.2";
const MIN = 20;
const MAX = 60;
const DEFAULT = 33;

const clamp = (pct: number) => Math.min(MAX, Math.max(MIN, pct));

function apply(grid: HTMLElement | null, pct: number) {
  grid?.style.setProperty("--search-left", `${pct}%`);
  // The open place floats beside the list (RightColumn, MESITA-6504), outside
  // the grid: it reads the same width from the root.
  document.documentElement.style.setProperty("--search-left", `${pct}%`);
}

export function ColumnResizer() {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const pct = useRef(DEFAULT);

  const grid = () =>
    ref.current?.closest<HTMLElement>("[data-search-grid]") ?? null;
  const set = (next: number, save: boolean) => {
    pct.current = clamp(next);
    apply(grid(), pct.current);
    ref.current?.setAttribute("aria-valuenow", String(Math.round(pct.current)));
    if (save) {
      try {
        localStorage.setItem(KEY, String(pct.current));
      } catch {
        // Private mode: the width lasts for this visit only.
      }
    }
  };

  useEffect(() => {
    let saved = NaN;
    try {
      saved = Number(localStorage.getItem(KEY));
    } catch {
      // No storage: keep the default.
    }
    if (Number.isFinite(saved) && saved > 0) set(saved, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back to the design's 420px: drop the override and forget the width.
  const reset = () => {
    grid()?.style.removeProperty("--search-left");
    document.documentElement.style.removeProperty("--search-left");
    const box = grid()?.getBoundingClientRect();
    pct.current = box && box.width > 0 ? clamp((420 / box.width) * 100) : DEFAULT;
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was kept.
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = grid()?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const move = (ev: PointerEvent) =>
      set(((ev.clientX - box.left) / box.width) * 100, false);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      set(pct.current, true);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft") set(pct.current - step, true);
    else if (e.key === "ArrowRight") set(pct.current + step, true);
    else if (e.key === "Home") set(MIN, true);
    else if (e.key === "End") set(MAX, true);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("guest.search.resizeColumn")}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={DEFAULT}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={reset}
      className="group absolute inset-y-0 right-0 z-40 hidden w-3 cursor-col-resize touch-none items-center justify-center outline-none md:flex"
      data-search-resizer
    >
      <span className="bg-border group-hover:bg-foreground/40 group-focus-visible:bg-foreground h-12 w-1 rounded-full transition-colors" />
    </div>
  );
}
