"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { goBack } from "@/lib/navigate";
import { Panel } from "@/components/shared/Panel";
import { Skeleton, SkeletonLine } from "@/components/shared/Skeleton";

// The Reserve page's own placeholder, so the place screen's skeleton
// (place/[id]/loading.tsx) never stands in for it (MESITA-4443, Pato:
// "NAVIGATE IMMEDIATELY … THEN WITH THE LOADING GRAY PLACEHOLDERS WAIT").
// It is the When step's real frame (MESITA-5317: only data is grey): the
// header with no box (Back, the 32px round photo, the name), the three thin
// step segments with "When · 1 of 3", the Date panel (the month calendar, five weeks of 44px chips, MESITA-5378), the
// Time panel (four 48px chips a row, then How flexible?), and the pinned
// round button. The place screen prefetches this frame, so a Reserve tap
// paints it at once. Back works while it waits.
const CHIP = "border-foreground/20 bg-card rounded-xl border";

export default function PlaceReserveLoading() {
  const router = useRouter();
  return (
    <div className="bg-background relative flex flex-1 flex-col overflow-hidden" aria-busy>
      <div className="flex min-h-0 flex-1 flex-col px-4">
        <div className="pt-2 pb-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goBack(router)}
              className="hover:bg-muted -ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition"
              aria-label="Back"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden />
            </button>
            <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
            <SkeletonLine className="min-w-0 flex-1 text-base leading-tight" bar="w-40" />
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="grid flex-1 grid-cols-3 gap-1.5">
              <span className="bg-reserve h-1 rounded-full" />
              <span className="bg-border h-1 rounded-full" />
              <span className="bg-border h-1 rounded-full" />
            </div>
            <p className="shrink-0 text-base" aria-hidden>
              <span className="font-semibold">When</span>
              <span className="text-muted-foreground"> · 1 of 3</span>
            </p>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden py-4">
          <Panel title="Date">
            <div className="px-4 pt-3 pb-4">
              <div aria-hidden className="mb-2 grid grid-cols-7 gap-1.5">
                {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                  <span key={d} className="text-muted-foreground text-center text-base leading-5">
                    {d}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 35 }, (_, i) => (
                  <span key={i} className={`${CHIP} h-11`} />
                ))}
              </div>
            </div>
          </Panel>
          <Panel title="Time">
            <div className="px-4 pt-3 pb-4">
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 8 }, (_, i) => (
                  <span key={i} className={`${CHIP} h-12`} />
                ))}
              </div>
              <div className="border-border mt-4 border-t pt-4">
                <p className="mb-2 text-base font-semibold">How flexible?</p>
                <div className="grid grid-cols-3 gap-2">
                  {Array.from({ length: 3 }, (_, i) => (
                    <span key={i} className={`${CHIP} h-12`} />
                  ))}
                </div>
              </div>
            </div>
          </Panel>
        </div>
        <div className="border-border -mx-4 shrink-0 border-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Skeleton className="h-14 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
