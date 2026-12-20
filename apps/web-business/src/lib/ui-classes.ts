import { cn } from "./utils";

// Shared Tailwind class strings for form primitives + feedback boxes.

export const ERROR_BOX_CLASS =
  "rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive";

// ── Shared pill / CTA classes (Single Place place surface, MESITA-2086) ─────
// Kept verbatim when MESITA-2089 deleted web-business so cards still match.
export const FOCUS_RING_CLASS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export const TOUCH_TARGET_CLASS =
  "relative after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:w-full after:-translate-y-1/2 after:content-['']";

export const PILL_BUTTON_CLASS = `bg-action-business text-action-business-foreground inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`;

export const CTA_BUTTON_CLASS = `bg-action-business text-action-business-foreground inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition hover:opacity-90 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`;

// A class a server page calls or joins lives here, never in a "use client"
// file: there the server gets a stand-in, so a call crashes the page and a
// string draws nothing (MESITA-7495).
/** One pill of a pill row (PerformanceTabs.tsx). */
export const pillClass = (on: boolean) =>
  cn(
    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors",
    on ? "bg-foreground text-paper" : "text-foreground/80 hover:bg-muted",
    FOCUS_RING_CLASS,
    "focus-visible:ring-inset focus-visible:ring-offset-0",
  );

/** A block that has not loaded yet: the admin's one skeleton bone (grey,
 *  pulsing, rounded-lg), for every loading state the console draws. */
export const BONE_CLASS = "bg-muted animate-pulse rounded-lg";
