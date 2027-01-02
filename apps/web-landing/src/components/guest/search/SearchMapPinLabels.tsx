"use client";

// Imported from the old guest web's SearchMapPinLabels.tsx (f89818baa^;
// MESITA-6438).

import { useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import {
  MAP_PIN_NAME_MIN_ZOOM,
  estimateLabelRect,
  pickVisiblePinLabels,
} from "./map-pin-labels";

type PinLabelItem = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  clearance: number;
};

type PinLabelOverlay = {
  onAdd: () => void;
  draw: () => void;
  onRemove: () => void;
  setMap: (map: object | null) => void;
  getPanes: () => { floatPane: HTMLElement } | null;
  getMap: () => { getZoom: () => number | undefined } | null;
  getProjection: () => {
    fromLatLngToDivPixel: (latLng: {
      lat: () => number;
      lng: () => number;
    }) => { x: number; y: number } | null;
  } | null;
};

type MapsNamespace = {
  maps: {
    OverlayView: new () => PinLabelOverlay;
    LatLng: new (
      lat: number,
      lng: number,
    ) => { lat: () => number; lng: () => number };
  };
};

function mapsNamespace(): MapsNamespace["maps"] | null {
  const g = (globalThis as { google?: MapsNamespace }).google;
  return g?.maps ?? null;
}

/** Floating pin names from zoom 14; haloed map type, never a chip (MESITA-2748). The focused pin always wins collisions (d4a). */
export function SearchMapPinLabels({
  items,
  focusedId,
}: {
  items: PinLabelItem[];
  focusedId: string | null;
}) {
  const map = useMap();
  const dataRef = useRef({ items, focusedId });
  const overlayRef = useRef<PinLabelOverlay | null>(null);

  // NEW PINS REDRAW THE LABELS DIRECTLY, never by firing the map's "idle"
  // (MESITA-3040). `items` is a fresh array on every SearchMap render, and a
  // synthetic idle also reached ViewportReporter, which stored the viewport,
  // which re-rendered SearchMap: an endless render loop that starved every
  // tab tap off Search (the screen never left /search) and could end in
  // React error #185.
  useEffect(() => {
    dataRef.current = { items, focusedId };
    overlayRef.current?.draw();
  }, [items, focusedId]);

  useEffect(() => {
    const maps = mapsNamespace();
    if (!map || !maps) return;

    let div: HTMLDivElement | null = null;
    const overlay = new maps.OverlayView();

    overlay.onAdd = () => {
      div = document.createElement("div");
      div.className =
        "pointer-events-none absolute inset-0 overflow-visible [&_*]:pointer-events-none";
      div.setAttribute("aria-hidden", "true");
      overlay.getPanes()?.floatPane.appendChild(div);
    };

    overlay.draw = () => {
      if (!div) return;
      const zoom = overlay.getMap()?.getZoom() ?? 0;
      if (zoom < MAP_PIN_NAME_MIN_ZOOM) {
        div.replaceChildren();
        return;
      }
      const projection = overlay.getProjection();
      if (!projection) return;

      const { items: pinItems, focusedId: focus } = dataRef.current;
      const candidates = pinItems
        .map((item) => {
          const point = projection.fromLatLngToDivPixel(
            new maps.LatLng(item.lat, item.lng),
          );
          if (!point) return null;
          return {
            id: item.id,
            title: item.title,
            clearance: item.clearance,
            x: point.x,
            y: point.y,
            focused: item.id === focus,
          };
        })
        .filter((c): c is NonNullable<typeof c> => c != null);

      const visible = pickVisiblePinLabels(candidates);
      const frag = document.createDocumentFragment();
      for (const c of candidates) {
        if (!visible.has(c.id)) continue;
        const rect = estimateLabelRect(c.x, c.y, c.title, c.clearance);
        const el = document.createElement("div");
        el.textContent = c.title;
        // Cartographic caption (MESITA-2748): ink + white halo, never a chip.
        el.className = "text-ds-caption-2 absolute max-w-[10.5rem] truncate";
        el.style.left = `${rect.left}px`;
        el.style.top = `${rect.top}px`;
        el.style.width = `${rect.right - rect.left}px`;
        el.style.color = c.focused ? "var(--ds-ink)" : "var(--ds-muted)";
        el.style.fontWeight = c.focused ? "600" : "500";
        el.style.paintOrder = "stroke fill";
        el.style.webkitTextStroke = "2px var(--ds-paper)";
        el.style.textShadow =
          "-1px 0 0 var(--ds-paper), 1px 0 0 var(--ds-paper), 0 -1px 0 var(--ds-paper), 0 1px 0 var(--ds-paper), 0 0 2px var(--ds-paper)";
        if (c.focused) el.style.zIndex = "2";
        frag.appendChild(el);
      }
      div.replaceChildren(frag);
    };

    overlay.onRemove = () => {
      div?.remove();
      div = null;
    };

    overlay.setMap(map);
    overlayRef.current = overlay;
    const redraw = () => overlay.draw();
    const zoom = map.addListener("zoom_changed", redraw);
    const idle = map.addListener("idle", redraw);
    redraw();
    return () => {
      zoom.remove();
      idle.remove();
      overlayRef.current = null;
      overlay.setMap(null);
    };
  }, [map]);

  return null;
}
