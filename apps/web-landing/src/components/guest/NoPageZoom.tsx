"use client";

import { useEffect } from "react";

// NO PAGE ZOOM ON A PHONE (MESITA-6849, Pato 2026-12-13: "you should not be
// able to make zooms on guest web narrow, only in the map"). The guest
// layout's viewport says maximum-scale=1, user-scalable=no, which Android
// honours; iOS Safari ignores it for a pinch, so here its pinch is cancelled
// anywhere but inside an element marked `data-map-zoom` (the Discover map,
// whose own pinch zooms the map). Double tap: `touch-action: manipulation`
// on the guest shell (globals.css). Focus zoom: every field is 16px on a
// phone (MESITA-6848).
const onMap = (target: EventTarget | null) =>
  target instanceof Element && target.closest("[data-map-zoom]") !== null;

export function NoPageZoom() {
  useEffect(() => {
    const gesture = (e: Event) => {
      if (!onMap(e.target)) e.preventDefault();
    };
    const move = (e: TouchEvent) => {
      // iOS adds `scale` to a two-finger touchmove.
      const scale = (e as TouchEvent & { scale?: number }).scale;
      if (e.touches.length > 1 && scale !== undefined && scale !== 1 && !onMap(e.target)) e.preventDefault();
    };
    document.addEventListener("gesturestart", gesture, { passive: false });
    document.addEventListener("gesturechange", gesture, { passive: false });
    document.addEventListener("touchmove", move, { passive: false });
    return () => {
      document.removeEventListener("gesturestart", gesture);
      document.removeEventListener("gesturechange", gesture);
      document.removeEventListener("touchmove", move);
    };
  }, []);
  return null;
}
