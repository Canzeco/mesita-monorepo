"use client";

// THE RATING PINS, FROM md (MESITA-6571, the Round 4 board R4Search). Each
// place on the map is a white pill reading its stars ("★ 4.6"); the selected
// place is an ink pill with its name, on top. Below zoom 14 the pills shrink
// to small white dots, so a whole city stays readable; the selected place
// keeps its name pill at every zoom. A place with no rating shows its name
// (capped), a Premier place wears a 2px amber ring (decision: logged on
// MESITA-6571). The phone keeps the disk Markers (SearchMap `pinLook`).
//
// SearchMapPinLabels' pattern: one OverlayView, its data through a ref and
// draw() called directly, never by firing the map's "idle" (MESITA-3040).
// The layer sits in `overlayMouseTarget` so the pills take clicks, and each
// pill is cut off from the map's own hits and gestures
// (`preventMapHitsAndGesturesFrom`), so a pin tap is never a map click or
// the start of a drag. Nodes are reused by place id; text goes in through
// `textContent` only. The pills are `tabIndex=-1`: the list beside the map
// is the keyboard's way to every place.

import { useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import { isPremierPlace } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { MAP_PREMIER_PIN_COLOR } from "@/lib/map-defaults";
import { cardFacts } from "../home/place-card";
import { MAP_PIN_NAME_MIN_ZOOM } from "./map-pin-labels";

type Pane = { overlayMouseTarget: HTMLElement };

type RatingPinOverlay = {
  onAdd: () => void;
  draw: () => void;
  onRemove: () => void;
  setMap: (map: object | null) => void;
  getPanes: () => Pane | null;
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
    OverlayView: (new () => RatingPinOverlay) & {
      preventMapHitsAndGesturesFrom?: (el: Element) => void;
    };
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

type Located = Place & { lat: number; lng: number };

/** The pill's look, the board's: white, 7 / 12, 13px bold ink, soft shadow. */
function stylePill(el: HTMLButtonElement, selected: boolean, premier: boolean, dot: boolean) {
  const s = el.style;
  s.position = "absolute";
  s.transform = "translate(-50%, -50%)";
  s.border = "0";
  s.margin = "0";
  s.cursor = "pointer";
  s.whiteSpace = "nowrap";
  s.overflow = "hidden";
  s.textOverflow = "ellipsis";
  s.fontFamily = "var(--font-body), Inter, system-ui, sans-serif";
  s.lineHeight = "16px";
  s.boxShadow = premier
    ? `0 0 0 2px ${MAP_PREMIER_PIN_COLOR}, 0 2px 8px rgba(0,0,0,.2)`
    : "0 2px 8px rgba(0,0,0,.2)";
  s.zIndex = selected ? "3" : premier ? "2" : "1";
  if (dot) {
    // Below zoom 14: a small white dot, no words.
    s.width = "12px";
    s.height = "12px";
    s.padding = "0";
    s.borderRadius = "999px";
    s.background = "#ffffff";
    s.maxWidth = "";
    s.fontSize = "0";
    return;
  }
  s.width = "";
  s.height = "";
  s.padding = "7px 12px";
  s.borderRadius = "999px";
  s.fontSize = "13px";
  s.fontWeight = "700";
  s.maxWidth = "180px";
  s.background = selected ? "#171717" : "#ffffff";
  s.color = selected ? "#ffffff" : "#171717";
}

export function SearchMapRatingPins({
  places,
  selectedId,
  onTapPlacePin,
}: {
  places: Located[];
  selectedId: string | null;
  onTapPlacePin: (place: Place) => void;
}) {
  const map = useMap();
  const dataRef = useRef({ places, selectedId });
  const tapRef = useRef(onTapPlacePin);
  const overlayRef = useRef<RatingPinOverlay | null>(null);

  // The page's tap handler is new on every render: kept, never a redraw.
  useEffect(() => {
    tapRef.current = onTapPlacePin;
  }, [onTapPlacePin]);

  // NEW PLACES OR A NEW SELECTION REDRAW DIRECTLY (MESITA-3040).
  useEffect(() => {
    dataRef.current = { places, selectedId };
    overlayRef.current?.draw();
  }, [places, selectedId]);

  useEffect(() => {
    const maps = mapsNamespace();
    if (!map || !maps) return;

    let layer: HTMLDivElement | null = null;
    const nodes = new globalThis.Map<string, HTMLButtonElement>();
    const overlay = new maps.OverlayView();

    const pinFor = (id: string): HTMLButtonElement => {
      const known = nodes.get(id);
      if (known) return known;
      const el = document.createElement("button");
      el.type = "button";
      el.tabIndex = -1;
      el.dataset.searchPin = id;
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        const place = dataRef.current.places.find((p) => p.id === id);
        if (place) tapRef.current(place);
      });
      maps.OverlayView.preventMapHitsAndGesturesFrom?.(el);
      nodes.set(id, el);
      return el;
    };

    overlay.onAdd = () => {
      layer = document.createElement("div");
      layer.style.position = "absolute";
      layer.style.left = "0";
      layer.style.top = "0";
      layer.dataset.searchRatingPins = "";
      overlay.getPanes()?.overlayMouseTarget.appendChild(layer);
    };

    overlay.draw = () => {
      if (!layer) return;
      const projection = overlay.getProjection();
      if (!projection) return;
      const zoom = overlay.getMap()?.getZoom() ?? 0;
      const small = zoom < MAP_PIN_NAME_MIN_ZOOM;
      const { places: items, selectedId: selected } = dataRef.current;
      const seen = new Set<string>();
      for (const place of items) {
        const point = projection.fromLatLngToDivPixel(
          new maps.LatLng(place.lat, place.lng),
        );
        if (!point) continue;
        seen.add(place.id);
        const el = pinFor(place.id);
        const isSelected = place.id === selected;
        const rating = cardFacts(place).rating;
        const text = isSelected || !rating ? place.name : `★ ${rating}`;
        const dot = small && !isSelected;
        if (el.textContent !== (dot ? "" : text)) el.textContent = dot ? "" : text;
        el.setAttribute("aria-label", rating ? `${place.name}, ★ ${rating}` : place.name);
        el.setAttribute("aria-pressed", isSelected ? "true" : "false");
        stylePill(el, isSelected, isPremierPlace(place), dot);
        el.style.left = `${point.x}px`;
        el.style.top = `${point.y}px`;
        if (el.parentNode !== layer) layer.appendChild(el);
      }
      for (const [id, el] of nodes) {
        if (seen.has(id)) continue;
        el.remove();
        nodes.delete(id);
      }
    };

    overlay.onRemove = () => {
      layer?.remove();
      layer = null;
      nodes.clear();
    };

    overlay.setMap(map);
    overlayRef.current = overlay;
    const redraw = () => overlay.draw();
    const zoom = map.addListener("zoom_changed", redraw);
    redraw();
    return () => {
      zoom.remove();
      overlayRef.current = null;
      overlay.setMap(null);
    };
  }, [map]);

  return null;
}
