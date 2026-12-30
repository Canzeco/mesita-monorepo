"use client";

// THE CARD BY ITS PIN (MESITA-8176). From md it follows the selected pin as
// the map moves (map-card-spot.ts), and is out of sight while the pin is off
// the map. On a phone it sits at the map's foot, over the sheet, whatever the
// pin does. Moved by hand, never by React state: a drag draws nothing again.

import { type ReactNode, useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";

import { cn } from "@/lib/utils";

import { cardSpot } from "./map-card-spot";
import { getSightFrame } from "./sight-frame";

/** Room kept from the clear window's edges, px: the zoom buttons at the right
 *  and Google's mark at the foot stay in sight. */
const EDGE = 16;
const RIGHT = 76;
const FOOT = 32;

type PinOverlay = {
  onAdd: () => void;
  draw: () => void;
  onRemove: () => void;
  setMap: (map: object | null) => void;
  getProjection: () => {
    fromLatLngToContainerPixel: (at: object) => { x: number; y: number } | null;
  } | null;
};
type Maps = {
  OverlayView: new () => PinOverlay;
  LatLng: new (lat: number, lng: number) => object;
};

export function SearchMapCard({
  at: { lat, lng },
  children,
}: {
  at: { lat: number; lng: number };
  children: ReactNode;
}) {
  const map = useMap();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const maps = (globalThis as { google?: { maps?: Maps } }).google?.maps;
    const el = box.current;
    if (!map?.getDiv() || !maps || !el) return;
    const wide = window.matchMedia("(min-width: 48rem)");
    // Drawn for its projection alone: it adds nothing to the map.
    const overlay = new maps.OverlayView();
    const seat = () => {
      if (!wide.matches) {
        el.style.transform = "";
        el.style.visibility = "visible";
        return;
      }
      const pin = overlay
        .getProjection()
        ?.fromLatLngToContainerPixel(new maps.LatLng(lat, lng));
      if (!pin) return;
      const { width, height } = map.getDiv().getBoundingClientRect();
      const f = getSightFrame();
      const spot = cardSpot(
        pin,
        { width: el.offsetWidth, height: el.offsetHeight },
        {
          left: f.left * width,
          top: f.top * height + EDGE / 2,
          right: f.right * width - RIGHT,
          bottom: f.bottom * height - FOOT,
        },
      );
      el.style.transform = `translate(${spot.left}px, ${spot.top}px)`;
      const onMap =
        pin.x >= 0 && pin.x <= width && pin.y >= 0 && pin.y <= height;
      el.style.visibility = onMap ? "visible" : "hidden";
    };
    overlay.onAdd = () => {};
    overlay.onRemove = () => {};
    overlay.draw = seat;
    overlay.setMap(map);
    seat();
    const moved = map.addListener("bounds_changed", seat);
    const sized = new ResizeObserver(seat);
    sized.observe(el);
    sized.observe(map.getDiv());
    return () => {
      moved.remove();
      sized.disconnect();
      overlay.setMap(null);
    };
  }, [map, lat, lng]);

  return (
    <div
      ref={box}
      // Hidden until it is seated, so it never flashes at the map's corner.
      className={cn(
        "pointer-events-auto invisible absolute",
        "max-md:inset-x-4 max-md:bottom-7",
        "md:top-0 md:left-0 md:w-[min(340px,calc(100%-84px))]",
      )}
    >
      {children}
    </div>
  );
}
