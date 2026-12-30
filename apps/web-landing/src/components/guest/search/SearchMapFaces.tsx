"use client";

// A PREMIER PLACE'S PHOTO ON THE MAP (MESITA-8156): laid over its marker's
// white disc (search-map-icons.ts), which keeps the tap and the pink ring. A
// marker's icon cannot hold a remote picture, so this is an overlay. A place
// that is also a Partner wears a small green dot at the photo's corner. A
// photo that fails to load leaves the white disc and its ring.
//
// The photos live in the markers' own pane, each one step over its disc
// (`z`), so the tapped pin and the blue dot still draw over them (THE STACK,
// search-map-icons.ts). The root has no z-index, or it would lift them all.

import { useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import { photoUrl } from "@mesita/place-profile";

export type MapFace = {
  id: string;
  lat: number;
  lng: number;
  photo: string | undefined;
  partner: boolean;
  /** Its place in the markers' stack. */
  z: number;
};

type FaceOverlay = {
  onAdd: () => void;
  draw: () => void;
  onRemove: () => void;
  setMap: (map: object | null) => void;
  getPanes: () => { markerLayer: HTMLElement } | null;
  getProjection: () => {
    fromLatLngToDivPixel: (at: object) => { x: number; y: number } | null;
  } | null;
};
type Maps = {
  OverlayView: new () => FaceOverlay;
  LatLng: new (lat: number, lng: number) => object;
};

function faceElement(face: MapFace): HTMLElement {
  const el = document.createElement("div");
  el.className = "absolute size-[42px] -translate-x-1/2 -translate-y-1/2";
  el.dataset.mapFace = face.id;
  if (face.photo) {
    const img = document.createElement("img");
    img.alt = "";
    img.className = "size-full max-w-none rounded-full object-cover";
    // The saved small size, else the original, else the bare disc.
    const original = face.photo;
    const small = photoUrl(original, "thumb");
    img.onerror = () => {
      if (small !== original && img.src !== original) img.src = original;
      else img.remove();
    };
    img.src = small;
    el.append(img);
  }
  if (face.partner) {
    const dot = document.createElement("span");
    dot.className =
      "absolute -right-[7px] -bottom-[7px] size-[18px] rounded-full border-[3px] border-ds-paper bg-(--ds-buy-credits)";
    el.append(dot);
  }
  return el;
}

export function SearchMapFaces({ faces }: { faces: MapFace[] }) {
  const map = useMap();
  const facesRef = useRef(faces);
  const overlayRef = useRef<FaceOverlay | null>(null);

  useEffect(() => {
    facesRef.current = faces;
    overlayRef.current?.draw();
  }, [faces]);

  useEffect(() => {
    const maps = (globalThis as { google?: { maps?: Maps } }).google?.maps;
    if (!map || !maps) return;
    let root: HTMLDivElement | null = null;
    // Kept between draws, so a zoom moves a photo and never reloads it.
    const drawn = new Map<string, { key: string; el: HTMLElement }>();
    const overlay = new maps.OverlayView();
    overlay.onAdd = () => {
      root = document.createElement("div");
      root.className = "pointer-events-none absolute top-0 left-0";
      root.setAttribute("aria-hidden", "true");
      overlay.getPanes()?.markerLayer.append(root);
    };
    overlay.draw = () => {
      const projection = overlay.getProjection();
      if (!root || !projection) return;
      const live = new Set<string>();
      for (const face of facesRef.current) {
        const at = projection.fromLatLngToDivPixel(
          new maps.LatLng(face.lat, face.lng),
        );
        if (!at) continue;
        live.add(face.id);
        const key = `${face.photo ?? ""}|${face.partner}`;
        let held = drawn.get(face.id);
        if (held?.key !== key) {
          held?.el.remove();
          held = { key, el: faceElement(face) };
          drawn.set(face.id, held);
          root.append(held.el);
        }
        held.el.style.left = `${at.x}px`;
        held.el.style.top = `${at.y}px`;
        held.el.style.zIndex = String(face.z);
      }
      for (const [id, { el }] of drawn) {
        if (live.has(id)) continue;
        el.remove();
        drawn.delete(id);
      }
    };
    overlay.onRemove = () => {
      root?.remove();
      root = null;
      drawn.clear();
    };
    overlay.setMap(map);
    overlayRef.current = overlay;
    return () => {
      overlayRef.current = null;
      overlay.setMap(null);
    };
  }, [map]);

  return null;
}
