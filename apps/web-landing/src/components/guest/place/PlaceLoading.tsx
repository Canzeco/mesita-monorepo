"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { PlaceProfileSkeleton } from "@mesita/place-profile";

import { useSlideOverClose } from "../overlay/SlideOverShell";
import { GetAppBar } from "./GetAppBar";
import { goBack } from "./nav";
import { PlaceLayer } from "./PlaceLayer";

/** The place screen's silhouette while consumer-place-get answers: the
 *  shared skeleton, where the place will sit, in the place's own layout. Back
 *  (the wide window's close) works, so a slow place can be left. */
export function PlaceLoading() {
  const router = useRouter();
  const plainBack = useCallback(() => goBack(router, "/discover"), [router]);
  const onBack = useSlideOverClose(plainBack);
  return (
    <PlaceLayer>
      <PlaceProfileSkeleton wide foot={<GetAppBar />} onBack={onBack} />
    </PlaceLayer>
  );
}
