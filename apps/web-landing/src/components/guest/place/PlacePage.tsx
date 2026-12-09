"use client";

import type { ReactNode } from "react";
import type { PlaceDetail } from "@mesita/place-profile";

import { PlaceLayer } from "./PlaceLayer";
import { PlaceView } from "./PlaceView";

// A PLACE'S OWN ADDRESS, OPENED DIRECTLY (MESITA-6437; the old guest web's
// PlaceDetailPageBody). Below lg the place is the whole screen with Back.
// From lg the shell shows three columns: `desktop` (Home's feed) in the
// centre here, and the place itself in the right column (the @place slot's
// own page), so the place is drawn there and not twice.
export function PlacePage({
  place,
  placeRef,
  desktop,
}: {
  place: PlaceDetail;
  placeRef: string;
  /** What the centre shows from lg: Home's feed. */
  desktop?: ReactNode;
}) {
  return (
    <>
      <PlaceLayer className={desktop ? "lg:hidden" : undefined}>
        <PlaceView place={place} placeRef={placeRef} />
      </PlaceLayer>
      {desktop ? <div className="hidden min-h-0 flex-1 flex-col lg:flex">{desktop}</div> : null}
    </>
  );
}
