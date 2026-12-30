"use client";

import { SlideOverShell } from "@/components/guest/overlay/SlideOverShell";
import { PlaceRouteError } from "@/components/guest/place/PlaceRouteError";
import { DiscoverScreen } from "@/components/guest/search/DiscoverScreen";

// A pasted place whose read failed (not a 404): the same window over
// Discover's map the place would have had, as loading.tsx draws it, never a
// page of its own (MESITA-8176).
export default function PlaceProfileError({
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  return (
    <>
      <SlideOverShell>
        <PlaceRouteError retry={retry} />
      </SlideOverShell>
      <div className="hidden min-h-0 flex-1 flex-col md:flex">
        <DiscoverScreen />
      </div>
    </>
  );
}
