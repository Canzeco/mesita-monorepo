"use client";

import { cn } from "../lib/cn";
import { PLACE_BONE_CLASS } from "../lib/ui";

// The place-name title for the detail header (page + modal). Centred on the
// bar in bold sans (Pato, 2026-12-28, MESITA-8120); it sat at the left
// beside the chevron since MESITA-2619.
// The name stays clean in the top chrome: no build state (a place guests
// open is built, MESITA-6926) and no seal: the Premier tag before the category
// says it (MESITA-5101).
// A NULL NAME IS ONE STILL ON ITS WAY (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): a 16px
// bone in this same row, where the name will stand (PlaceTopBarSkeleton).

export function PlaceDetailTitle({
  placeName,
  className,
  nameClassName,
}: {
  placeName: string | null;
  className?: string;
  /** The name's own line: one, cut, unless the host says more. */
  nameClassName?: string;
}) {
  return (
    <h1
      className={cn(
        "m-0 flex min-w-0 flex-1 items-center justify-center gap-ds-sm text-ds-callout font-bold tracking-tight",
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
          <span className={cn("truncate", nameClassName)}>{placeName}</span>
        </>
      )}
    </h1>
  );
}
