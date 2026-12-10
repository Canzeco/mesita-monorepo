"use client";

import type { ReactNode } from "react";
import type { PlaceDetail } from "@mesita/place-profile";

import { SlideOverShell } from "../overlay/SlideOverShell";
import { PlaceLayer } from "./PlaceLayer";
import { PlaceView } from "./PlaceView";

// A PLACE'S OWN ADDRESS, OPENED DIRECTLY (MESITA-6437; the old guest web's
// PlaceDetailPageBody). Since MESITA-6563, from md the place is the centred
// modal over Home's grid at every width; the notes below are history. Below lg the place is the whole screen with Back.
// From lg the shell shows three columns: `desktop` (Home's feed) in the
// centre here, and the place itself in the right column (the @place slot's
// own page), so the place is drawn there and not twice. On a tablet
// (MESITA-6442) the centre is the same feed and the place slides over it,
// as it does when opened from a card.
export function PlacePage({
  place,
  placeRef,
  desktop,
}: {
  place: PlaceDetail;
  placeRef: string;
  /** What the centre shows from md: Home's feed. */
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
