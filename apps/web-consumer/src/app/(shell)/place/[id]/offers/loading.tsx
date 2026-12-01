"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { goBack } from "@/lib/navigate";

import { BONE_ON_INK, Skeleton, SkeletonLine } from "@/components/shared/Skeleton";
import { cn } from "@/lib/utils";

// The Offers page's own placeholder (MESITA-4379), OffersPageBody's real
// frame with only the data grey (MESITA-5317): the black full-width header
// (Back, the 32 × 48 photo, the name over the balance, the white "Offers"
// pill), the white offer cards on the grey ground (MESITA-5254), and the
// pinned pay bar with its round button.

/** One offer's card (MESITA-5254): the badge, three lines, the stepper. */
function OfferCardBone() {
  return (
    <div className="bg-card flex min-h-16 shrink-0 items-center gap-3 rounded-2xl p-3">
      <Skeleton className="h-16 w-[72px] shrink-0 rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col">
        <SkeletonLine className="text-base" bar="w-40" />
        <SkeletonLine className="text-base" bar="w-28" />
      </div>
      <Skeleton className="h-9 w-24 shrink-0 rounded-full" />
    </div>
  );
}

export default function PlaceOffersLoading() {
  const router = useRouter();
  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col overflow-hidden" aria-busy>
      <header className="bg-foreground text-paper flex min-h-16 shrink-0 items-center gap-2 py-2 pr-4 pl-1">
        <button
          type="button"
          aria-label="Back"
          onClick={() => goBack(router)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
        </button>
        <span className={cn(BONE_ON_INK, "h-8 w-12 shrink-0 rounded-md max-[359px]:hidden")} />
        <div className="min-w-0 flex-1">
          <span className="relative block text-base leading-tight">
            &nbsp;
            <span className={cn(BONE_ON_INK, "absolute inset-y-1/5 left-0 w-40 rounded-full")} />
          </span>
        </div>
        <span className="type-eyebrow bg-paper text-foreground shrink-0 rounded-full px-2.5 py-1">Offers</span>
      </header>
      <div className="bg-muted flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 pt-3">
        <OfferCardBone />
        <OfferCardBone />
        <OfferCardBone />
        <div className="bg-card border-border -mx-4 mt-auto border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Skeleton className="h-12 w-full rounded-full" />
        </div>
      </div>
      <p role="status" className="sr-only">
        Loading offers
      </p>
    </div>
  );
}
