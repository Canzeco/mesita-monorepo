"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { PlaceProfile, type PlaceDetail } from "@mesita/place-profile";

import { SocialPlaceList } from "@/components/guest/home/SocialPlaceList";

import { goBack } from "./nav";
import { useGuestPlaceActions } from "./place-actions";
import { usePlaceMoreMenu } from "./PlaceMoreMenu";
import { usePlaceTracking } from "./track";

// THE PLACE SCREEN ON THE WEB (MESITA-6437): the shared place screen
// (@mesita/place-profile's PlaceProfile: the top bar, then the scrolling
// body), read-only, with the web's buttons. PlacePage and PlaceColumn both
// draw it; they differ only in where it sits. Its Social tab is J8's
// SocialPlaceList (MESITA-6440).
export function PlaceView({
  place,
  placeRef,
  track = true,
}: {
  place: PlaceDetail;
  placeRef: string;
  /** Count the view and a share open. Off for a twin drawn beside the page
   *  that already counts them (the right column on a direct open). */
  track?: boolean;
}) {
  const router = useRouter();
  const { actions, sheets } = useGuestPlaceActions(place, placeRef);
  const more = usePlaceMoreMenu(place);
  usePlaceTracking(place.id, track);
  const onBack = useCallback(() => goBack(router, "/"), [router]);
  // The Social tab (MESITA-6440): the same reduced rows as Home › Social,
  // for this place alone.
  const renderSocial = useCallback(() => <SocialPlaceList placeId={place.id} />, [place.id]);
  return (
    <>
      <PlaceProfile
        place={place}
        onBack={onBack}
        actions={{ ...actions, onMore: more.onMore, renderSocial }}
        hideMore={!more.onMore}
      />
      {sheets}
      {more.menu}
    </>
  );
}
