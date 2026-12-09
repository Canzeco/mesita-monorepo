"use client";

import { PlaceRouteError } from "@/components/guest/place/PlaceRouteError";

// The place in the right column on a failed read that is not a 404
// (MESITA-4917): Back and Try again, inside the column.
export default function PlaceSlotError({ retry }: { error: Error; retry: () => void }) {
  return <PlaceRouteError retry={retry} />;
}
