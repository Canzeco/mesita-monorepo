"use client";

import { useState, useSyncExternalStore } from "react";

import { cn } from "../../lib/cn";
import type { OfferSlide } from "../../lib/offers";

export { offerSlides, offersLabel, type OfferInput, type OfferSlide } from "../../lib/offers";

// THE OFFER SLIDES, ONE COPY FOR EVERY SCREEN (MESITA-4151). Home's offer
// button, Search's strip and the place screen's Offers tile read the same
// slides on the same clock, so a place says the same offer in the same words
// and colour wherever it appears. The buttons themselves stay with their
// screens (Home's is a link in web-consumer); this file is the words, the
// beat and the moving track.

// THE OFFER BEAT (MESITA-3467, Pato: "switching across all the offers, every
// two seconds ... like a carousel"): ONE clock for every offer button on the
// page, so the buttons on screen change together. It counts up every 2s while
// anything listens, and skips a beat while the page is hidden or (Home's
// list beat only) was scrolled in the last 600ms, so nothing moves under a
// moving list.
export const OFFER_BEAT_MS = 2000;
/** The place screen's row ticks every 500ms and each tile changes on every
 *  second tick, Reserve on the even ones and Offers on the odd: each moves
 *  once a second, half a second apart, so a time never reads as paired with
 *  an offer (Pato, MESITA-4170: "not syncronized ... each one to change must
 *  be 1 second, and 500ms of difference"; one pair a second in MESITA-4160).
 *  One clock, so the gap holds whichever tile mounts first. */
// EVERY 2 SECONDS (Pato, 2026-11-23, MESITA-4759: "moving too fast, instead
// of every sec make it every 2 secs"): the tick is 1s, so each tile changes
// every 2s and the two stay 1s apart.
export const ROW_TICK_MS = 1000;
export const ROW_TICKS_PER_CHANGE = 2;
const SCROLL_QUIET_MS = 600;

let lastScrollAt = 0;
function onScroll() {
  lastScrollAt = Date.now();
}

/** One clock per period, shared by every button that reads it. */
type Beat = { count: number; subscribe: (listener: () => void) => () => void };
const beats = new Map<number, Beat>();

function beatFor(ms: number): Beat {
  const found = beats.get(ms);
  if (found) return found;
  const listeners = new Set<() => void>();
  // THE PLACE SCREEN'S ROW NEVER STALLS (Pato, 2026-11-17, MESITA-4217:
  // "OFFER AND RESERVATIONS TOOOO MUST ROTATE EVERY SECOND, SOMETIMES IT GETS
  // STUCK"): the scroll pause froze both boxes whenever the page or the photo
  // carousel moved. Only Home's list beat still waits out a scroll.
  const pausesOnScroll = ms !== ROW_TICK_MS;
  let timer: ReturnType<typeof setInterval> | null = null;
  const b: Beat = {
    count: 0,
    subscribe(listener) {
      listeners.add(listener);
      if (!timer) {
        timer = setInterval(() => {
          if (document.hidden) return;
          if (pausesOnScroll && Date.now() - lastScrollAt < SCROLL_QUIET_MS) return;
          b.count += 1;
          for (const l of listeners) l();
        }, ms);
        // Capture: lists scroll inside their own boxes, not the window. The
        // row beat ignores scrolling, so it never listens.
        if (pausesOnScroll) {
          document.addEventListener("scroll", onScroll, { capture: true, passive: true });
        }
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
          if (pausesOnScroll) {
            document.removeEventListener("scroll", onScroll, { capture: true });
          }
        }
      };
    },
  };
  beats.set(ms, b);
  return b;
}

/** The shared beat: a count that rises every `ms` (2s by default). The
 *  server render reads 0. */
export function useOfferBeat(ms: number = OFFER_BEAT_MS): number {
  const b = beatFor(ms);
  return useSyncExternalStore(b.subscribe, () => b.count, () => 0);
}

const REDUCE = "(prefers-reduced-motion: reduce)";

function subscribeReduced(listener: () => void) {
  const query = window.matchMedia(REDUCE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** The phone asks for less motion: the offer button holds one slide. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
}

/** The slide the shared beat shows now, plus the one it just left (for the
 *  slide-up). Under reduced motion it holds the first voucher slide, so the
 *  Offers page stays one tap away (MESITA-4151), else the first slide. */
export function useOfferSlide(
  slides: OfferSlide[],
  ms: number = OFFER_BEAT_MS,
  /** Change every `every` ticks of the clock, `phase` ticks early (the
   *  place screen's row, MESITA-4170). One slide a tick by default. */
  { every = 1, phase = 0 }: { every?: number; phase?: number } = {},
): { index: number; previous: number | null } {
  const beatNow = Math.floor((useOfferBeat(ms) + phase) / every);
  const reduced = useReducedMotion();
  // The beat this button first drew on: no slide-up on arrival.
  const [firstBeat] = useState(beatNow);
  const n = slides.length;
  if (reduced) return { index: Math.max(0, slides.findIndex((s) => s.section !== null)), previous: null };
  if (n <= 1) return { index: 0, previous: null };
  const index = beatNow % n;
  return { index, previous: beatNow === firstBeat ? null : (beatNow - 1 + n) % n };
}

// THE SLIDE-UP (MESITA-3467): the old words leave upward, the new words rise
// from below, 300ms ease-out, clipped inside the still box. It ships with the
// track (MESITA-4151) so every app that draws the place screen has it; React
// hoists and dedupes the tag by its href. Reduced motion: no movement.
const OFFER_SLIDE_CSS = `@keyframes offer-in{from{transform:translateY(100%)}to{transform:translateY(0)}}
@keyframes offer-out{from{transform:translateY(0)}to{transform:translateY(-100%)}}
.offer-in{animation:offer-in 300ms ease-out both}
.offer-out{animation:offer-out 300ms ease-out both}
.offer-in-slow{animation:offer-in 500ms ease-out both}
.offer-out-slow{animation:offer-out 500ms ease-out both}
@media (prefers-reduced-motion:reduce){.offer-in,.offer-in-slow{animation:none}.offer-out,.offer-out-slow{display:none}}`;

/** The ink pill beside a slide's words. */
const OFFER_PILL =
  "bg-foreground text-paper shrink-0 rounded-md px-1.5 py-0.5 text-xs leading-none font-bold tabular-nums";

function OfferWords({
  slide,
  short = false,
  plain = false,
  full = false,
  bare = false,
  inline = false,
  className,
}: {
  slide: OfferSlide;
  short?: boolean;
  plain?: boolean;
  full?: boolean;
  bare?: boolean;
  inline?: boolean;
  className?: string;
}) {
  // ONE LINE IN A THIRD (MESITA-5142): the small-caps lead beside the words,
  // "TOMORROW 14:30". The lead gives way first; the words never clip.
  if (inline) {
    return (
      <span className={cn("absolute inset-0 flex items-center justify-center gap-1 px-1 leading-none whitespace-nowrap", className)}>
        {slide.lead ? <span className="min-w-0 truncate text-[0.625rem] leading-[1.4] font-bold tracking-wider uppercase opacity-90">{slide.lead}</span> : null}
        <span className="shrink-0">{slide.pillShort}</span>
      </span>
    );
  }
  // THE WORDS ALONE (Pato, 2026-11-28, MESITA-5096: "only focus on the
  // carousel … like the offers button"; "don't mention pay nor prepay"):
  // "5% to 10% Back", "10% to 30% Bonus" on the slide's own colour, no lead,
  // no ink pill, no "+".
  if (bare) {
    return (
      <span className={cn("absolute inset-0 flex items-center justify-center px-2", className)}>
        <span className="truncate text-sm font-semibold tabular-nums">{slide.pillShort.replace(/\+/g, "")}</span>
      </span>
    );
  }
  // THE WHOLE OFFER IN ONE LINE where there is room (Pato, 2026-11-21,
  // MESITA-4615: "if enough space, do mention the full offer: Prepay Up to
  // 30% Bonus. only in the card view"): the Loyalty Card's full-width tile
  // reads "Prepay up to +30% Bonus" (Prepay shows the best size).
  // THE BONUS IN A BLACK BOX (Pato, 2026-11-22, MESITA-4656: "the bonus
  // must be inside a box … the amount of bonus in a black box with white
  // text again"): the lead in ink, then the pill, one size up from the chips'.
  if (full) {
    return (
      <span className={cn("absolute inset-0 flex items-center justify-center gap-2 px-2", className)}>
        {slide.lead ? <span className="min-w-0 truncate text-base font-semibold">{slide.lead}</span> : null}
        {/* "UP TO" INSIDE THE BOX (Pato, 2026-11-22, MESITA-4661: "up to goes
            in the black box"): Prepay, then [Up To +30% Bonus], title case
            (MESITA-4663). */}
        <span className="bg-foreground text-paper shrink-0 rounded-md px-2 py-1 text-sm leading-none font-bold tabular-nums">
          {slide.pill}
        </span>
      </span>
    );
  }
  return (
    <span className={cn("absolute inset-0 flex items-center justify-center gap-1.5", className)}>
      {/* A slide with no lead is the whole offer in the black tag (the place
          screen's Offers box, MESITA-4157). */}
      {plain && slide.stacked ? (
        <span className="flex min-w-0 flex-col items-center leading-none">
          <span className="max-w-full truncate">{slide.stacked.top}</span>
          <span className="mt-0.5 max-w-full truncate text-[0.625rem] leading-[1.4] font-bold tracking-wider uppercase opacity-75">{slide.stacked.under}</span>
        </span>
      ) : plain ? (
        // The chip's words alone (the place screen's row, MESITA-4160):
        // "Prepay +30%", "Pay 5% Back", "Today 20:00".
        // A small-caps caption over the big number (MESITA-4167): PREPAY /
        // +30%, TODAY / 20:30.
        <span className="flex min-w-0 flex-col items-center leading-none">
          {slide.lead ? <span className="mb-0.5 max-w-full truncate text-[0.625rem] leading-[1.4] font-bold tracking-wider uppercase opacity-75">{slide.lead}</span> : null}
          {/* No "Up to" in the small tile (MESITA-4709): "10% Back"; "Back", never "cashback", since MESITA-4725. */}
          <span className="max-w-full truncate">{slide.pillShort}</span>
        </span>
      ) : (
        <>
          {slide.lead ? <span className="truncate">{short ? slide.short : slide.lead}</span> : null}
          {/* "Up To" in the pill everywhere Prepay shows (MESITA-4676), as on
              the Loyalty Card's tile (MESITA-4661/4663). */}
          <span className={cn(OFFER_PILL, !slide.lead && "truncate")}>
            {/* The narrow card drops "Up to" (MESITA-4709). */}
            {short ? slide.pillShort : slide.pill}
          </span>
        </>
      )}
    </span>
  );
}

/** The moving words inside a still box, hidden from screen readers (the
 *  box's label lists every offer once). Keyed by slide so each change replays
 *  the slide-up. */
export function OfferTrack({
  slides,
  index,
  previous,
  short,
  plain,
  full,
  bare,
  inline,
}: {
  slides: OfferSlide[];
  index: number;
  previous: number | null;
  /** One line, lead beside the words: the place screen's thirds (MESITA-5142). */
  inline?: boolean;
  short?: boolean;
  /** The place screen's chips: the words alone, a 500ms slide (MESITA-4160). */
  plain?: boolean;
  /** The whole offer in one line, where the tile is wide (MESITA-4615). */
  full?: boolean;
  /** The words alone, no lead or pill: Home's photo (MESITA-5096). */
  bare?: boolean;
}) {
  const slow = plain || inline;
  const inCls = slow ? "offer-in-slow" : "offer-in";
  const outCls = slow ? "offer-out-slow" : "offer-out";
  return (
    <span className="relative block h-full w-full overflow-hidden" aria-hidden>
      <style href="mesita-offer-slide" precedence="default">
        {OFFER_SLIDE_CSS}
      </style>
      {previous !== null ? (
        <OfferWords key={`out-${slides[previous].key}-${index}`} slide={slides[previous]} short={short} plain={plain} full={full} bare={bare} inline={inline} className={outCls} />
      ) : null}
      <OfferWords key={`in-${slides[index].key}`} slide={slides[index]} short={short} plain={plain} full={full} bare={bare} inline={inline} className={previous !== null ? inCls : undefined} />
    </span>
  );
}
