"use client";

// THE PHONE'S SHEET (MESITA-8176): the list over the map's lower part, at a
// peek or raised. The handle's tap goes between the two, and so does a drag:
// from the handle always, and from anywhere on the sheet while it is lowered
// (its list does not scroll then). While a finger drags, the sheet is moved by
// hand; letting go gives it back to its class, which slides it home.

import {
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useRef,
  useState,
} from "react";

/** A press that moves less than this is a tap, px. */
const TAP_SLOP = 8;
/** A flick this fast decides by its direction, px per ms. */
const FLICK = 0.4;

type Drag = {
  id: number;
  startY: number;
  /** The sheet's offset from raised when the finger came down. */
  from: number;
  /** The same at the peek: as low as it goes. */
  low: number;
  y: number;
  at: number;
  speed: number;
  moved: boolean;
};

export function usePhoneSheet(active: boolean) {
  const [raised, setRaised] = useState(false);
  const drag = useRef<Drag | null>(null);
  // The click that ends a drag is not a tap on what lies under the finger.
  const swallow = useRef(false);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      swallow.current = false;
      if (!active || !e.isPrimary || e.button !== 0) return;
      const onHandle = (e.target as Element).closest("[data-sheet-handle]");
      if (raised && !onHandle) return;
      // A finger holds what it touched by itself; a quick mouse would leave
      // the handle before the drag begins.
      if (e.pointerType === "mouse") onHandle?.setPointerCapture(e.pointerId);
      const el = e.currentTarget;
      const peek = Number.parseFloat(
        getComputedStyle(el).getPropertyValue("--sheet-peek"),
      );
      const low = Math.max(0, el.offsetHeight - (peek || 0));
      drag.current = {
        id: e.pointerId,
        startY: e.clientY,
        from: raised ? 0 : low,
        low,
        y: e.clientY,
        at: e.timeStamp,
        speed: 0,
        moved: false,
      };
    },
    [active, raised],
  );

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const by = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.abs(by) < TAP_SLOP) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const ms = e.timeStamp - d.at;
    if (ms > 0) d.speed = (e.clientY - d.y) / ms;
    d.y = e.clientY;
    d.at = e.timeStamp;
    const to = Math.max(0, Math.min(d.from + by, d.low));
    e.currentTarget.style.transition = "none";
    e.currentTarget.style.transform = `translateY(${to}px)`;
  }, []);

  const end = useCallback((e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    e.currentTarget.style.transition = "";
    e.currentTarget.style.transform = "";
    if (e.type === "pointercancel") return;
    swallow.current = true;
    const to = d.from + (e.clientY - d.startY);
    setRaised(Math.abs(d.speed) > FLICK ? d.speed < 0 : to < d.low / 2);
  }, []);

  const onClickCapture = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!swallow.current) return;
    swallow.current = false;
    // A key's click is never a drag's.
    if (e.detail === 0) return;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return {
    raised: active && raised,
    setRaised,
    sheetProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onClickCapture,
    },
  };
}
