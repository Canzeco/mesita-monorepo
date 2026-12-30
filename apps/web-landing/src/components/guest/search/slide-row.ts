import type { WheelEvent } from "react";

// A ROW THAT SLIDES SIDEWAYS: the Guide's cities and its filters.

/** A plain mouse wheel slides the row too. */
export function slideWithWheel(e: WheelEvent<HTMLElement>) {
  if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
}

/** Both rows fade over their last 56px. */
const FADE = 56;

/** The one that is on, brought to the row's middle when it is out of sight. */
export function keepInSight(row: HTMLElement | null, selector: string) {
  const on = row?.querySelector<HTMLElement>(selector);
  if (!row || !on) return;
  const from = on.offsetLeft - row.scrollLeft;
  if (from < 0 || from + on.offsetWidth > row.clientWidth - FADE)
    row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}
