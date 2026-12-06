"use client";

// Tab and Escape for a modal box (MESITA-5895). An aria-modal dialog keeps
// the keyboard inside it: Tab past the last control comes back to the first,
// Shift+Tab before the first goes to the last, and focus that left the box
// (a click on the backdrop) is brought back on the next Tab. Escape closes
// from anywhere while the box is open, because the listener is the
// document's, not the box's: a key handler on the box stops hearing Escape
// once focus has left it.
//
// One hook for every console dialog: the box's ref, whether it is open, and
// what Escape does. Focus on open is each dialog's own (autoFocus); focus
// back to the opener on close is its own effect, or useReturnFocus /
// <ReturnFocus /> below (MESITA-6029).

import { type RefObject, useEffect, useRef, useState } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** The box's controls a Tab can reach, in document order. */
export function focusables(box: HTMLElement): HTMLElement[] {
  return Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute("inert") && el.getAttribute("aria-hidden") !== "true");
}

/** Where Tab goes inside the box: null when the browser's own move is right. */
export function nextFocus(items: readonly HTMLElement[], active: Element | null, back: boolean, inside: boolean): HTMLElement | null {
  if (items.length === 0) return null;
  const first = items[0];
  const last = items[items.length - 1];
  if (!inside) return back ? last : first;
  if (back && active === first) return last;
  if (!back && active === last) return first;
  return null;
}

/** Focus back to the control that opened the box once it closes
 *  (MESITA-6029), for a box with no opener effect of its own. Call it in the
 *  component that mounts with the box (or render <ReturnFocus /> inside the
 *  box): the opener is read on the first render, before the box's autoFocus
 *  moves focus inside it, and focused again when the box unmounts. */
export function useReturnFocus(): void {
  const [opener] = useState(() => (typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      if (opener?.isConnected) opener.focus();
    },
    [opener],
  );
}

/** useReturnFocus as an element, for a box drawn inside a component that
 *  stays mounted while it is closed. */
export function ReturnFocus(): null {
  useReturnFocus();
  return null;
}

export function useModalKeys(box: RefObject<HTMLElement | null>, open: boolean, onEscape: () => void): void {
  // The newest onEscape, without re-adding the listener on every render.
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = box.current;
      if (!el) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        escape.current();
        return;
      }
      if (e.key !== "Tab") return;
      const active = document.activeElement;
      const items = focusables(el);
      const target = items.length === 0 ? el : nextFocus(items, active, e.shiftKey, !!active && el.contains(active));
      if (!target) return;
      e.preventDefault();
      if (target === el && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      target.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [box, open]);
}
