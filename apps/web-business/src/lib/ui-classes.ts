import { cn } from "./utils";

// Shared Tailwind class strings for form primitives + feedback boxes.

// On the design system (MESITA-7626): the error box is the status-red tone,
// the buttons the system's dark capsule, a tab its SegmentedControl segment.
export const ERROR_BOX_CLASS =
  "rounded-ds-md bg-ds-status-red px-ds-md py-ds-sm text-ds-caption-1 text-ds-status-red-ink";

// ── Shared pill / CTA classes (Single Place place surface, MESITA-2086) ─────
// Kept verbatim when MESITA-2089 deleted web-business so cards still match.
export const FOCUS_RING_CLASS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export const TOUCH_TARGET_CLASS =
  "relative after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:w-full after:-translate-y-1/2 after:content-['']";

/** The system's small capsule (30 tall, in a row), dark. */
export const PILL_BUTTON_CLASS = `bg-ds-ink text-ds-on-dark inline-flex h-ds-size-button-small items-center gap-ds-sm rounded-ds-full px-ds-lg text-ds-subhead font-semibold transition hover:opacity-90 disabled:opacity-ds-disabled ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`;

/** The system's main capsule (50 tall), dark. */
export const CTA_BUTTON_CLASS = `bg-ds-ink text-ds-on-dark inline-flex h-ds-size-button items-center gap-ds-sm rounded-ds-full px-ds-2xl text-ds-headline font-semibold transition hover:opacity-90 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`;

// A class a server page calls or joins lives here, never in a "use client"
// file: there the server gets a stand-in, so a call crashes the page and a
// string draws nothing (MESITA-7495).
/** One tab of a small pill row inside a page (Admin's List · Lifecycle,
 *  the account's settings); a page's sub-pages are SubPageBar. The system's
 *  SegmentedControl segment, 32 tall, 13px semibold ink; the lit one white
 *  with shadow-segment. No pink: this is where you are, not an action. */
export const pillClass = (on: boolean) =>
  cn(
    "text-ds-ink inline-flex h-8 shrink-0 items-center justify-center gap-ds-sm rounded-ds-xs px-ds-md text-ds-footnote font-semibold transition-colors",
    on ? "bg-ds-paper shadow-ds-segment" : "hover:bg-ds-fill-strong",
    FOCUS_RING_CLASS,
    "focus-visible:ring-inset focus-visible:ring-offset-0",
  );

/** A block that has not loaded yet: the system's Skeleton (a still
 *  fill-strong shape, 12px corner; nothing pulses), for every loading state
 *  the console draws. */
export const BONE_CLASS = "bg-ds-fill-strong rounded-ds-md";
