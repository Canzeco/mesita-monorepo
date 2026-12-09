import { PlaceProfileSkeleton } from "@mesita/place-profile";

import { PlaceLayer } from "./PlaceLayer";

/** The place screen's silhouette while consumer-place-get answers: the
 *  shared skeleton, where the place will sit. */
export function PlaceLoading() {
  return (
    <PlaceLayer>
      <PlaceProfileSkeleton />
    </PlaceLayer>
  );
}
