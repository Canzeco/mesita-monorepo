"use client";

import type { ReactNode } from "react";
import type { PlaceDetail } from "@mesita/place-profile";

import { SlideOverShell } from "../overlay/SlideOverShell";
import { PlaceLayer } from "./PlaceLayer";
import { PlaceView } from "./PlaceView";

// A PLACE'S OWN ADDRESS, OPENED DIRECTLY (MESITA-6437; the old guest web's
// PlaceDetailPageBody). From md the place is the centred modal over
// `desktop`, Discover's map (MESITA-6741); below md it is the whole screen
// with Back.
export function PlacePage({
  place,
  placeRef,
  desktop,
}: {
  place: PlaceDetail;
  placeRef: string;
  /** What the modal sits over from md: Discover's map. */
  desktop?: ReactNode;
}) {
  return (
    <>
      <SlideOverShell>
        <PlaceLayer>
          <PlaceView place={place} placeRef={placeRef} />
        </PlaceLayer>
      </SlideOverShell>
      {desktop ? <div className="hidden min-h-0 flex-1 flex-col md:flex">{desktop}</div> : null}
    </>
  );
}
