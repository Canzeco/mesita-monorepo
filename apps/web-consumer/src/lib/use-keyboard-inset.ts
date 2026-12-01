"use client";

// How many pixels the software keyboard is covering at the bottom of the
// LAYOUT viewport, or 0 when it is closed.
//
// WHY THIS EXISTS. `MobileFrame` is `h-dvh` and `BottomNav` is a flow sibling
// inside it, so every surface in the shell measures its height from the layout
// viewport. On iOS Safari the layout viewport does NOT shrink when the keyboard
// opens — only the VISUAL viewport does — so `dvh`, `bottom-0` and `position:
// fixed` all keep pointing at a strip of screen the keyboard is now sitting on.
// Anything anchored to the bottom (the tab bar, the map's results panel, a
// sticky Save button) is silently underneath it.
//
// THE DECLARATIVE HALF IS IN layout.tsx: `interactiveWidget:
// "resizes-content"` makes Chrome/Android shrink the layout viewport itself,
// which is strictly better because it needs no JS and no reflow on our side.
// Safari does not implement it, so this hook is the fallback — and the two
// compose rather than fight: where the browser already resized the content,
// `window.innerHeight` shrank with it and the delta below reads ~0.
//
// The THRESHOLD is what keeps iOS's collapsing URL bar out of this. That
// changes `innerHeight` and `visualViewport.height` together, so the delta
// stays near zero; a keyboard moves them apart by hundreds of pixels.

import { useEffect, useState } from "react";

/** Below this, treat the delta as browser chrome rather than a keyboard. */
const KEYBOARD_MIN_PX = 60;

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const read = () => {
      // offsetTop matters when the guest pans the visual viewport: the covered
      // strip is what is left below the visible box, not the raw height gap.
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      setInset(covered > KEYBOARD_MIN_PX ? Math.round(covered) : 0);
    };

    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
    };
  }, []);

  return inset;
}

// IS THE KEYBOARD UP? (MESITA-5305, Pato: "when the keyboard opens in mobile,
// hide the bottom menu"). `MobileFrame` hides the tab bar on this.
//
// The inset above cannot answer it alone: on Chrome/Android
// `resizes-content` shrinks the layout viewport with the keyboard, so the
// inset reads ~0 while the keyboard is plainly up. What both browsers share is
// that the VISUAL viewport gets shorter than it was a moment ago, so this keeps
// the tallest visual height seen at the current width (an orientation change
// starts over) and calls the keyboard up when the screen is that much shorter
// AND a text field has focus. The focus half keeps a split-screen resize from
// counting; the height half keeps Android's Back (keyboard down, field still
// focused) and an iPad's hardware keyboard from counting.
//
// Touch screens only: a desktop browser has no software keyboard, and a
// shortened desktop window must never lose its bar.

/** Taller than any browser chrome, shorter than any phone keyboard. */
const KEYBOARD_OPEN_SHRINK_PX = 150;

const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function typingFocused(): boolean {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    return !NOT_TYPED.has(el.type) && !el.readOnly && !el.disabled;
  }
  return false;
}

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia("(pointer: coarse)").matches) return;

    let width = window.innerWidth;
    let tallest = vv.height;
    let timer = 0;

    const read = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        tallest = vv.height;
      }
      tallest = Math.max(tallest, vv.height);
      setOpen(typingFocused() && tallest - vv.height > KEYBOARD_OPEN_SHRINK_PX);
    };
    // Focus moves before the keyboard does; read after this turn settles.
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(read, 0);
    };

    read();
    vv.addEventListener("resize", read);
    document.addEventListener("focusin", later);
    document.addEventListener("focusout", later);
    return () => {
      window.clearTimeout(timer);
      vv.removeEventListener("resize", read);
      document.removeEventListener("focusin", later);
      document.removeEventListener("focusout", later);
    };
  }, []);

  return open;
}
