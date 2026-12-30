"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { PlaceProfile, type PlaceDetail } from "@mesita/place-profile";

import { SocialPlaceList } from "@/components/guest/home/SocialPlaceList";

import { SlideOverTitle, useSlideOverClose } from "../overlay/SlideOverShell";
import { GetAppBar } from "./GetAppBar";
import { goBack } from "./nav";
import { useGuestPlaceActions } from "./place-actions";
import { usePlaceMoreMenu } from "./PlaceMoreMenu";
import { usePlaceTracking } from "./track";

// THE PLACE SCREEN ON THE WEB (MESITA-6437): the shared place screen
// (@mesita/place-profile's PlaceProfile: the top bar, then the scrolling
// body), read-only, with the web's buttons. PlacePage and PlaceColumn both
// draw it; they differ only in where it sits. It is the one host that asks
// for the `wide` layout: from lg the place fills the wide window in two
// columns, the Get the app bar at the left one's foot (MESITA-8176). Its Social tab is J8's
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
  const more = usePlaceMoreMenu(place, placeRef);
  usePlaceTracking(place.id, track);
  // In the tablet's slide-over, Back slides the panel out first.
  const plainBack = useCallback(() => goBack(router, "/discover"), [router]);
  const onBack = useSlideOverClose(plainBack);
  // The Social tab (MESITA-6440): the same reduced rows as Home › Social,
  // for this place alone.
  const renderSocial = useCallback(() => <SocialPlaceList placeId={place.id} />, [place.id]);
  return (
    <>
      <PlaceProfile
        place={place}
        wide
        foot={<GetAppBar />}
        onBack={onBack}
        actions={{ ...actions, onMore: more.onMore, moreHidden: !more.onMore, renderSocial }}
      />
      <SlideOverTitle>{place.name}</SlideOverTitle>
      {sheets}
      {more.menu}
    </>
  );
}
