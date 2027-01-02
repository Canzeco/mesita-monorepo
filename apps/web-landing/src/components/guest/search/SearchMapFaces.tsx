"use client";

// A PLACE'S PHOTO ON THE MAP (MESITA-8156, MESITA-8176): laid over its
// marker's white disc (search-map-icons.ts), which keeps the tap. The ring is
// white, gold for Premier; the tapped one wears an ink outline. A Partner
// carries its best bonus, "Up to N%", in green under the photo. A marker's icon cannot hold a remote picture, so this is an overlay. A photo that fails
// to load leaves the place's emoji or initial.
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
  /** The place's emoji or initial, for a disc with no photo. */
  mark: string;
  premier: boolean;
  held: boolean;
  /** The Partner's bonus as words ("Up to 20%"), or nothing. */
  bonus: string | null;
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

const PILL =
  "absolute top-[38px] left-1/2 -translate-x-1/2 rounded-full bg-(--ds-buy-credits) px-1 text-ds-caption-2 font-bold whitespace-nowrap text-(--ds-on-buy-credits) shadow-ds-card";

function faceElement(face: MapFace): HTMLElement {
  const el = document.createElement("div");
  el.dataset.mapFace = face.id;
  el.className = "absolute size-12 -translate-x-1/2 -translate-y-1/2";
  const disc = document.createElement("div");
  disc.className = [
    "bg-ds-paper text-ds-ink shadow-ds-float flex size-full items-center justify-center overflow-hidden rounded-full border-[3px] text-ds-title-3 leading-none font-semibold",
    face.premier ? "border-ds-premier-gold" : "border-ds-paper",
    face.held ? "outline-ds-ink outline-[3px]" : "",
  ].join(" ");
  if (face.photo) {
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.className = "size-full max-w-none object-cover";
    // The saved small size, else the original, else the emoji.
    const original = face.photo;
    const small = photoUrl(original, "thumb");
    img.onerror = () => {
      if (small !== original && img.src !== original) img.src = original;
      else img.replaceWith(face.mark);
    };
    img.src = small;
    disc.append(img);
  } else {
    disc.append(face.mark);
  }
  el.append(disc);
  if (face.bonus) {
    const pill = document.createElement("span");
    pill.className = PILL;
    pill.textContent = face.bonus;
    el.append(pill);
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
        const key = `${face.photo ?? ""}|${face.mark}|${face.premier}|${face.held}|${face.bonus ?? ""}`;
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
