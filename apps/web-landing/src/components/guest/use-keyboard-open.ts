"use client";

import { useEffect, useState } from "react";

// IS THE PHONE'S KEYBOARD UP? (MESITA-6848, Pato 2026-12-13: "if i open
// keyboard on mobile web (narrow) then disappear the bottom menu"). The web
// has no keyboard event, so two signs, either one enough:
//   - a field that takes typing has focus (works on iOS, whose keyboard does
//     not resize the page);
//   - the visual viewport is more than 150px shorter than the window
//     (Android Chrome, and a keyboard opened some other way).
// A checkbox, radio, button or range never raises a keyboard.

const NO_KEYBOARD = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

function takesTyping(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NO_KEYBOARD.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

export function useKeyboardOpen(): boolean {
  const [focused, setFocused] = useState(false);
  const [shrunk, setShrunk] = useState(false);
  useEffect(() => {
    const check = () => setFocused(takesTyping(document.activeElement));
    // focusout fires before the next field's focusin: wait a frame so a hop
    // between two fields does not flash the bar.
    const out = () => requestAnimationFrame(check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", out);
    const vv = window.visualViewport;
    const resize = () => {
      if (vv) setShrunk(window.innerHeight - vv.height > 150);
    };
    vv?.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", out);
      vv?.removeEventListener("resize", resize);
    };
  }, []);
  return focused || shrunk;
}
