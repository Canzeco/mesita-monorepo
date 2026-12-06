"use client";

import { cn } from "../lib/cn";
import { PLACE_BONE_CLASS } from "../lib/ui";

// The place-name title for the detail header (page + modal). Since
// MESITA-2619 it sits at the LEFT beside the back chevron in bold sans, the
// way Instagram sets a profile's username; it was centred in the serif
// display face.
// decision: Pato (MESITA-451, revised) — the live "Enriching" state moved
// off the title into a dedicated chip in the profile summary (before the
// category chip, see PlaceDetailBody), so the name stays clean in the
// top chrome. The name carries no seal: the Premier tag before the category
// says it (MESITA-5101).
// A NULL NAME IS ONE STILL ON ITS WAY (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): a 16px
// bone in this same row, where the name will stand (PlaceTopBarSkeleton).

export function PlaceDetailTitle({
  placeName,
  className,
}: {
  placeName: string | null;
  className?: string;
}) {
  return (
    <h1
      className={cn(
        "m-0 flex min-w-0 flex-1 items-center gap-1.5 text-base font-bold tracking-tight",
        className,
      )}
    >
      {placeName == null ? (
        <span aria-hidden className={cn(PLACE_BONE_CLASS, "h-4 w-40 max-w-full")} />
      ) : (
        <>
          {/* NO RED SEAL AFTER THE NAME (Pato, 2026-11-28, MESITA-5101: "the
              premier tag is enough"): the yellow Premier tag before the
              category says it. */}
          <span className="truncate">{placeName}</span>
        </>
      )}
    </h1>
  );
}
