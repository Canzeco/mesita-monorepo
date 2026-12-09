"use client";

import { PlaceRouteError } from "@/components/guest/place/PlaceRouteError";

// The place and its pages on a failed read that is not a 404 (MESITA-4917):
// Back and Try again.
export default function PlaceError({ retry }: { error: Error; retry: () => void }) {
  return <PlaceRouteError retry={retry} />;
}
