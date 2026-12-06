"use client";

import { Z_LOCAL_OVERLAY } from "@/lib/z-index";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import {
  OVERLAY_BACKDROP_CLASS,
  OVERLAY_EASE,
  overlayExitMs,
  useEscapeLayer,
} from "@/components/consumer/overlay/overlay-presence";
import { APP_CARD_ID } from "@/components/consumer/MobileFrame";

// State-driven overlays (no route change), opened by component state:
// LocalSheet, the whole card, is the Wallet's Prepay and Pay modals
// (PayPage); LocalDialog, centred and sized by its content, is every
// dialog: the destructive yes/no confirms, Location, Categories, Ask AI,
// Add a place, Add a card, Privacy, the QR's Why?.
// Same motion language as the route modal shell (SlideOverShell).
//
// Positioning: by default these PORTAL into the MobileFrame card
// (APP_CARD_ID) so the backdrop covers the WHOLE app — chrome bands
// included — without `fixed` (which escapes the card on desktop and dims
// the entire monitor). Rendering in place would anchor to whatever
// positioned ancestor happens to be nearest, leaving TopBar/BottomNav
// visible and clickable. z-[130] sits above the route-modal host (z-[120])
// and below the Toaster (z-[140]).
//
// Presence: the parent just flips `open`. When `open` goes false the
// overlay plays the exit transition before unmounting.

function useLocalPresence(open: boolean, startShown = false) {
  // `shown` drives the CSS transition classes; `mounted` keeps the DOM alive
  // through the exit transition.
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open && startShown);

  useEffect(() => {
    // All state flips happen inside rAF/timeout callbacks (never in the
    // effect body — react-hooks/set-state-in-effect). On open that also
    // gives the double-rAF beat: mount the closed frame first or the enter
    // transition gets batched away and the overlay pops (see
    // overlay-presence.ts).
    if (open) {
      let second = 0;
      const first = requestAnimationFrame(() => {
        setMounted(true);
        second = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    const raf = requestAnimationFrame(() => setShown(false));
    const t = window.setTimeout(() => setMounted(false), overlayExitMs());
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [open]);

  return { mounted, shown };
}

// Focus in, focus back (MESITA-2939). Opening an overlay used to leave
// keyboard and screen-reader focus on the control behind the scrim; closing
// one dropped it on <body>. On open: remember what had focus, and once the
// panel mounts move focus to its first actionable control, or to the panel
// itself. A text field is never the first stop: focusing it pops the phone
// keyboard over a sheet the guest has not read yet, so the panel takes focus
// instead. A child that already placed focus inside (GeneratePlaceDialog's
// per-phase focus) is left alone. On close: return focus to the opener if it
// is still in the document and focus has not moved elsewhere meanwhile.
// The route panel (SlideOverShell) uses the same hook with `handOn`: its
// slot's loading shell is replaced by the segment's own shell a beat after
// it opens, so its opener is kept in one place for every route panel and
// passes to the panel that replaced it (one marked data-overlay-panel that
// already holds focus) instead of being dropped with the first.
const ACTIONABLE =
  'button:not([disabled]):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

function isTextField(el: Element) {
  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  return ![
    "button",
    "checkbox",
    "radio",
    "submit",
    "reset",
    "range",
    "color",
    "file",
    "image",
  ].includes(el.type);
}

const panelOpener: { el: HTMLElement | null } = { el: null };

export function useOverlayFocus(
  open: boolean,
  { handOn = false }: { handOn?: boolean } = {},
) {
  const own = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);

  const remember = useCallback(
    (within: HTMLElement | null) => {
      if (handOn ? panelOpener.el : own.current) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !within?.contains(active)
      ) {
        if (handOn) panelOpener.el = active;
        else own.current = active;
      }
    },
    [handOn],
  );

  useEffect(() => {
    if (!open) return;
    remember(panel.current);
    return () => {
      const back = handOn ? panelOpener.el : own.current;
      const active = document.activeElement;
      const stray =
        !active ||
        active === document.body ||
        (panel.current?.contains(active) ?? false);
      const handedOn =
        handOn &&
        !stray &&
        active instanceof HTMLElement &&
        active.closest("[data-overlay-panel]") !== null;
      if (handedOn) return;
      if (handOn) panelOpener.el = null;
      else own.current = null;
      if (back?.isConnected && stray) back.focus({ preventScroll: true });
    };
  }, [open, remember, handOn]);

  // Focus stays in (aria-modal): Tab past the last control wraps to the
  // first, Shift+Tab before the first wraps to the last. Only the panel that
  // holds focus acts, so a dialog over a sheet keeps its own loop.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const node = panel.current;
      const active = document.activeElement;
      if (!node || !(active instanceof HTMLElement) || !node.contains(active))
        return;
      const stops = Array.from(
        node.querySelectorAll<HTMLElement>(ACTIONABLE),
      ).filter((el) => el.getClientRects().length > 0);
      const first = stops[0];
      const last = stops.at(-1);
      if (!first || !last) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey && (active === first || active === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Callback ref: the panel mounts a frame or two after `open` flips
  // (presence + portal resolve), so an effect on `open` would find nothing.
  return useCallback(
    (node: HTMLDivElement | null) => {
      panel.current = node;
      if (!node || node.contains(document.activeElement)) return;
      remember(node);
      const first = node.querySelector<HTMLElement>(ACTIONABLE);
      const target = first && !isTextField(first) ? first : node;
      // preventScroll: the panel is still translated off-screen / scaled
      // down for its enter transition.
      target.focus({ preventScroll: true });
    },
    [remember],
  );
}

// Resolves the card portal target after mount (SSR-safe). Falls back to
// in-place rendering if the card isn't in the DOM (tests, storybook).
function useCardContainer() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // rAF keeps the setState out of the effect body (compiler lint); one
    // frame of delay before the portal resolves is invisible.
    const raf = requestAnimationFrame(() =>
      setEl(document.getElementById(APP_CARD_ID)),
    );
    return () => cancelAnimationFrame(raf);
  }, []);
  return el;
}

function CardPortal({ children }: { children: React.ReactNode }) {
  const card = useCardContainer();
  if (!card) return null;
  return createPortal(children, card);
}

// THE SHEET IS THE WHOLE CARD (using a reward, MESITA-3254): the Wallet's
// Prepay and Pay modals, its only callers. A short confirm is never a
// sheet: it is a LocalDialog, sized by its content (Docs › Design §D, "no
// fixed tall empty panels"). Two shapes, chosen by what the surface IS,
// never by how long its copy ran.
const SHEET_PANEL_CLASS =
  "bg-popover relative flex h-full min-h-0 flex-col overflow-hidden";

export function LocalSheet({
  open,
  onClose,
  children,
  ariaLabel,
  startShown = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  ariaLabel: string;
  /** Already up when it mounts open: a Back that restores it (MESITA-4846). */
  startShown?: boolean;
}) {
  const { mounted, shown } = useLocalPresence(open, startShown);
  useEscapeLayer(open, onClose);
  const panelRef = useOverlayFocus(open);

  if (!mounted) return null;

  return (
    <CardPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-hidden={!open}
        className={cn(
          "absolute inset-0 flex flex-col justify-end overflow-hidden",
          Z_LOCAL_OVERLAY,
          !open && "pointer-events-none",
        )}
      >
        <button
          type="button"
          aria-label="Close"
          tabIndex={-1}
          onClick={onClose}
          className={cn(
            OVERLAY_BACKDROP_CLASS,
            shown ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          ref={panelRef}
          tabIndex={-1}
          className={cn(
            SHEET_PANEL_CLASS,
            "outline-none",
            "transition-transform duration-300 motion-reduce:transition-none",
            OVERLAY_EASE,
            shown ? "translate-y-0" : "translate-y-full",
          )}
        >
          {children}
        </div>
      </div>
    </CardPortal>
  );
}

export function LocalDialog({
  open,
  onClose,
  children,
  ariaLabel,
  scroll = false,
  fit = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  ariaLabel: string;
  /** A tall dialog: the panel is always the overlay's full height and its
   *  child is the scroller (MESITA-2845). Never sized by its content, so its
   *  top never moves with it (MESITA-2965). Location's pin step only. */
  scroll?: boolean;
  /** Sized by its content up to the overlay's height, then its child
   *  scrolls: the panel is a column capped at the overlay (MESITA-4038).
   *  Every list-like dialog: Location, Categories, Ask AI, Add a place,
   *  Add a card, Privacy, Why?. */
  fit?: boolean;
}) {
  const { mounted, shown } = useLocalPresence(open);
  useEscapeLayer(open, onClose);
  const panelRef = useOverlayFocus(open);

  if (!mounted) return null;

  return (
    <CardPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={cn(
          "absolute inset-0 flex items-center justify-center overflow-hidden p-5",
          Z_LOCAL_OVERLAY,
          // A closing dialog stays mounted for its exit fade; without this
          // its invisible backdrop ate taps on the whole card, the bottom bar
          // included (MESITA-2762). LocalSheet already does the same.
          !open && "pointer-events-none",
        )}
      >
        <button
          type="button"
          aria-label="Close"
          tabIndex={-1}
          onClick={onClose}
          className={cn(
            OVERLAY_BACKDROP_CLASS,
            shown ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          ref={panelRef}
          tabIndex={-1}
          className={cn(
            "border-border bg-popover shadow-elev relative w-full max-w-sm overflow-hidden rounded-3xl border outline-none",
            scroll && "flex h-full min-h-0 flex-col",
            fit && "flex max-h-full min-h-0 flex-col",
            "transition-[opacity,transform] duration-300 motion-reduce:transition-none",
            OVERLAY_EASE,
            shown ? "scale-100 opacity-100" : "scale-95 opacity-0",
          )}
        >
          {children}
        </div>
      </div>
    </CardPortal>
  );
}
