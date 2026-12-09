"use client";

import { useCallback, useEffect, useRef } from "react";

// IMPORTED from the old guest web's LocalOverlay.tsx (f89818baa^) for the
// tablet's slide-over (MESITA-6442): only this hook and its two helpers.
// LocalSheet, LocalDialog and the MobileFrame portal stayed behind.
//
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

