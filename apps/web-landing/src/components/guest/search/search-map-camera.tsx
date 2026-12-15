"use client";

// THE VIEWPORT AND THE CAMERA (split from SearchMap.tsx, MESITA-7057): what
// the map reports up on idle, the one place the camera moves, and the
// programmatic-move and finger-down flags both read.

import { useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import {
  cameraStep,
  sameCamera,
  type CameraIntent,
  type CameraState,
} from "./camera-intent";

export type ViewportBox = {
  south: number;
  west: number;
  north: number;
  east: number;
};

/** Why an idle happened: the page moved the camera (`programmatic`), or
 *  nothing did and the map was only resized (`resized`, MESITA-2510);
 *  neither is the guest's move. */
export type ViewportMeta = { programmatic: boolean; resized: boolean };

type MapInstance = NonNullable<ReturnType<typeof useMap>>;

function readViewportBox(map: MapInstance): ViewportBox | null {
  const bounds = map.getBounds();
  if (!bounds) return null;
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  return {
    south: sw.lat(),
    west: sw.lng(),
    north: ne.lat(),
    east: ne.lng(),
  };
}

/** A camera move the PAGE made (a tap's reveal, the location disc, a bar
 *  pick) is programmatic: its idle rebases the reload origin instead of
 *  counting as travel. The flag is spent by the idle that ends the move, and
 *  a finger-drag clears it at once — a time window leaked (a slow panTo idle
 *  fired after 600ms and counted catalog browsing as travel), and a flag
 *  that only dragstart cleared turned a later pinch-zoom into "programmatic"
 *  too. Only cameraStep's real moves set it, so a no-op never strands it. */
let cameraMoveIsProgrammatic = false;

function noteProgrammaticCamera() {
  cameraMoveIsProgrammatic = true;
}

function noteUserMapDrag() {
  cameraMoveIsProgrammatic = false;
}

function takeProgrammaticIdle() {
  const programmatic = cameraMoveIsProgrammatic;
  cameraMoveIsProgrammatic = false;
  return programmatic;
}

/** A finger (or mouse button) is on the map: no reload fires under it. */
let fingerOnMap = false;

export function mapFingerIsDown(): boolean {
  return fingerOnMap;
}

export function ViewportReporter({
  onFirst,
  onUser,
  onMoveStart,
}: {
  onFirst?: (box: ViewportBox) => void;
  onUser?: (box: ViewportBox, meta: ViewportMeta) => void;
  onMoveStart?: () => void;
}) {
  const map = useMap();
  const first = useRef(true);
  // The camera at the last idle: an idle that finds it unchanged is a
  // resize, never the guest's move (MESITA-2510).
  const lastCamera = useRef<CameraState | null>(null);

  useEffect(() => {
    if (!map) return;
    const readCamera = (): CameraState | null => {
      const c = map.getCenter();
      const zoom = map.getZoom();
      return c && typeof zoom === "number"
        ? { lat: c.lat(), lng: c.lng(), zoom }
        : null;
    };
    const drag = map.addListener("dragstart", () => {
      noteUserMapDrag();
      onMoveStart?.();
    });
    // Any camera change — drag, pinch, wheel, an animated pan — cancels a
    // pending reload; the idle that ends it decides again.
    const moving = map.addListener("bounds_changed", () => {
      onMoveStart?.();
    });
    const listener = map.addListener("idle", () => {
      const box = readViewportBox(map);
      if (!box) return;
      const camera = readCamera();
      const unmoved = sameCamera(lastCamera.current, camera);
      lastCamera.current = camera;
      if (first.current) {
        first.current = false;
        takeProgrammaticIdle();
        onFirst?.(box);
        return;
      }
      // A resize (the band under the map changed height) leaves the camera
      // where it was: it is not the guest's move — counting it as one looped
      // a reload every reloadIdleSec with no touch (MESITA-2510).
      const programmatic = takeProgrammaticIdle();
      onUser?.(box, { programmatic, resized: !programmatic && unmoved });
    });
    // NO RELOAD UNDER A FINGER: a due reload waits while one rests on the
    // map (the page re-arms it), and a finger that lifts without moving
    // leaves it due. Capture phase, because the map's own handlers stop the
    // event; the lift is read on window, since a finger can leave the map
    // before it lifts.
    const div = map.getDiv();
    const down = () => {
      fingerOnMap = true;
    };
    const up = () => {
      fingerOnMap = false;
    };
    div.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      drag.remove();
      moving.remove();
      listener.remove();
      div.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      fingerOnMap = false;
    };
  }, [map, onFirst, onUser, onMoveStart]);

  return null;
}

// The one place the camera moves. Keyed on the intent OBJECT — each ask is
// a fresh one (`gen` keeps them distinct), so re-asking the same spot moves
// again after the guest wandered off, while plain re-renders (the object is
// state-held, never a literal) fight nobody. `cameraStep` decides: a reveal
// that is already on screen does nothing, a centre pans (panTo animates
// when the hop is short, as on Google Maps) and keeps the guest's zoom, a
// Location fits its viewport.
export function CameraDirector({ intent }: { intent: CameraIntent }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const step = cameraStep(
      intent,
      readViewportBox(map),
      map.getZoom() ?? null,
    );
    if (step.kind === "none") return;
    noteProgrammaticCamera();
    if (step.kind === "fit") {
      map.fitBounds(step.bounds);
      return;
    }
    map.panTo({ lat: step.lat, lng: step.lng });
    if (step.zoom != null) map.setZoom(step.zoom);
  }, [map, intent]);
  return null;
}
