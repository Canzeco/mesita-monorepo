"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// IMPORTED WHOLE from the old guest web (f89818baa^, components/consumer/
// overlay/overlay-presence.ts) for the tablet's slide-over (MESITA-6442).
// Two changes: the old lib/navigate.ts is not imported (the stub below), and
// Escape leaves a place dialog (PlaceDialog, which listens on its own) to
// close itself first.

/** The old lib/navigate.ts's mark for "this move was a Back or Forward"
 *  (MESITA-3644). The web has no screen-slide navigation, so a restored
 *  panel is never "already in": it always slides. */
function lastMoveWasTraverse(): boolean {
  return false;
}

// Shared enter/exit choreography for every overlay in the app (slide-overs,
// bottom sheets, centered dialogs). One hook so all overlays animate with the
// same timing and none of them forget the exit half.
//
// `open` drives the CSS transition classes; `requestClose` plays the exit
// transition and only then fires `onExited` (router.back() for route modals,
// setState(false) for local overlays). Guarded so double-taps and
// ESC+backdrop races can't fire onExited twice.

// Must be >= the longest overlay CSS transition (duration-300) so the exit
// finishes painting before onExited unmounts the tree.
const OVERLAY_MS = 320;

// ONE SLIDE PER OPEN (MESITA-2848). The @modal slot's loading frame draws
// the route's shell around its skeleton, and the segment's own layout
// replaces it a beat later with a new shell: a fresh mount, which would
// slide in a second time. A shell that mounts while another is open starts
// open, so the panel the guest already sees stays put and only its contents
// change. The count is of shells whose panel is in.
let openShells = 0;

// iOS-style decelerating push curve, shared by panel + sheet transitions.
export const OVERLAY_EASE = "ease-[cubic-bezier(0.32,0.72,0,1)]";

// Dimmed full-bleed dismiss control — every overlay shell uses this exact
// recipe so a route modal and a state sheet dim the same way.
export const OVERLAY_BACKDROP_CLASS =
  "absolute inset-0 cursor-default bg-black/40 backdrop-blur-sm transition-opacity duration-300 motion-reduce:transition-none";

// Under prefers-reduced-motion the shells disable their CSS transitions, so
// waiting the full exit duration would just be a dead-input window with a
// delayed URL restore — exit immediately instead.
export function overlayExitMs(): number {
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return 0;
  }
  return OVERLAY_MS;
}

// ESCAPE CLOSES THE TOP LAYER ONLY. One stack for every overlay that closes
// on Escape: the state sheets and dialogs (LocalOverlay) and the route panel
// (useOverlayPresence). The location dialog opens over the Prepay sheet
// (MESITA-4908), and a dialog opens inside the place panel (MESITA-6057):
// one key closed both, because each listened on its own. A layer joins the
// stack while it is active, so the one opened last is the one on top.
const escapeStack: object[] = [];

export function useEscapeLayer(active: boolean, onClose: () => void) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!active) return;
    const me = {};
    escapeStack.push(me);
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || escapeStack.at(-1) !== me) return;
      // A modal dialog opened inside the panel (the dots menu, the Maps
      // ask) is on top and closes on its own key listener.
      if (document.querySelector('[aria-modal="true"]:not([data-overlay-panel])')) return;
      latest.current();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      escapeStack.splice(escapeStack.indexOf(me), 1);
    };
  }, [active]);
}

// `active` ties the presence lifecycle to the overlay's visibility contract
// (for route modals: "the URL is still a modal route"). Next.js keeps an
// unmatched @modal slot's last tree MOUNTED across soft navigations, so the
// same hook instance can be hidden and later re-activated. On deactivation we
// must abort a queued exit navigation (a push during the exit window would
// otherwise get yanked by a late router.back()) and reset the closing latch;
// on (re)activation the enter choreography re-runs so the panel never
// "pops in" with stale open state.
export function useOverlayPresence(
  onExited: () => void,
  { active = true }: { active?: boolean } = {},
) {
  const [open, setOpen] = useState(() => active && openShells > 0);
  // RESTORED BY BACK, NOT OPENED (MESITA-3644). A Back onto a panel's route
  // (Reserve → the place under it) brings the slot's kept tree back. The
  // screen slide already uncovers it, so it shows open at once instead of
  // sliding in a second time. A tap clears the mark (lib/navigate.ts).
  const [leaving, setLeaving] = useState(false);
  const restored = active && !leaving && lastMoveWasTraverse();
  useEffect(() => {
    if (!open) return;
    openShells += 1;
    return () => {
      openShells -= 1;
    };
  }, [open]);
  const closing = useRef(false);
  const exitTimer = useRef<number | null>(null);
  const onExitedRef = useRef(onExited);

  // Latest-ref pattern kept inside an effect (the React 19 compiler lint
  // forbids ref writes during render).
  useEffect(() => {
    onExitedRef.current = onExited;
  });

  useEffect(() => {
    if (active) {
      // Double rAF: let the closed-state frame (translate-x-full / opacity-0)
      // actually paint before flipping to open, otherwise the browser batches
      // both states into one style resolution and the enter transition never
      // plays — the overlay just pops in (the exact bug this file exists
      // for). The second callback bails if a close raced in between.
      let second = 0;
      const first = requestAnimationFrame(() => {
        closing.current = false;
        setLeaving(false);
        second = requestAnimationFrame(() => {
          if (!closing.current) setOpen(true);
        });
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    // Deactivated (stale slot): abort any queued exit navigation and reset
    // so a future re-activation enters cleanly. State flips stay inside the
    // rAF callback (react-hooks/set-state-in-effect).
    if (exitTimer.current !== null) {
      window.clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
    const raf = requestAnimationFrame(() => {
      closing.current = false;
      setOpen(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [active]);

  // Unmount backstop: never let a queued router.back() outlive the overlay.
  useEffect(
    () => () => {
      if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
    },
    [],
  );

  const requestClose = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setLeaving(true);
    setOpen(false);
    exitTimer.current = window.setTimeout(() => {
      exitTimer.current = null;
      onExitedRef.current();
    }, overlayExitMs());
  }, []);

  // ESC closes, when this is the top layer. Detached while inactive (the
  // stale-slot case), so ESC on the underlying page can't fire a surprise
  // router.back().
  useEscapeLayer(active, requestClose);

  return { open: open || restored, requestClose };
}
