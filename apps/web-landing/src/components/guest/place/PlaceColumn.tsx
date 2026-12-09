"use client";

import type { PlaceDetail } from "@mesita/place-profile";

import { PlaceView } from "./PlaceView";

// THE PLACE IN THE RIGHT COLUMN (MESITA-6437; the old guest web's
// MemberPlaceModal + PlaceDetailModalShell). On desktop, choosing a card
// opens the place here while the feed stays where it was; the column
// scrolls on its own. The @place slot's layout puts it in a PlaceLayer, so
// below lg it is a full screen with Back instead.
export function PlaceColumn({
  place,
  placeRef,
  track = true,
}: {
  place: PlaceDetail;
  placeRef: string;
  track?: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <PlaceView place={place} placeRef={placeRef} track={track} />
    </div>
  );
}
