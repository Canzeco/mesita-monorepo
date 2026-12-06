"use client";

import { PANEL_CLASS } from "@/components/shared/Panel";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { goBack } from "@/lib/navigate";
import {
  PlaceDetailBodySkeleton,
  PlaceProfileSkeleton,
  PlaceTopBarSkeleton,
} from "@mesita/place-profile";
import { Skeleton } from "@/components/shared";
import { ReservationDetailModalShell } from "@/components/consumer/ReservationDetailModalShell";
import { ReservationPageFrame } from "@/components/consumer/ReservationPageFrame";
import { useSlideOverClose } from "@/components/consumer/overlay/SlideOverShell";
import { rollHomePath } from "@/lib/routes/map";
import { RESERVATION_FLOW } from "@/lib/reservation-status";
import { cn } from "@/lib/utils";

// The loading states of the detail screens, for their loading.tsx files.
// EACH ONE IS ITS LOADED SCREEN'S FRAME (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): the same
// bands, cards and rows at the same sizes and in the same order, so content
// lands without a jump. The slide-over ones render INSIDE the SlideOverShell
// that the segment's layout.tsx mounts, so the panel slides in once and the
// silhouette resolves to content in place. The reservation ones stand in
// the loaded screen's own frames (ReservationDetailModalShell,
// ReservationPageFrame) and draw the body's one ticket panel (header,
// stepper, Reference row) and its action rows, so neither header nor card
// is a copy.
// Client only for the live Backs (useSlideOverClose, the router); nothing
// here holds state.

// ── Place ────────────────────────────────────────────────────────────────

/** The direct link (/place/[id], PlaceDetailPageBody): the grey ground, the
 *  shell's bar hidden as the page hides it, the package's PlaceProfile
 *  silhouette.
 *  THE CHEVRON IS LIVE: this page hides the bottom bar, so an inert Back
 *  would leave a slow load with no way out. It does what the loaded page's
 *  does (PlaceDetailPageBody): back, or Home when this
 *  tab has no history. */
export function PlacePageSkeleton() {
  const router = useRouter();
  // Back where you came from, or Home on a cold open (lib/navigate.ts),
  // its tab rolled at the tap (MESITA-5436).
  const onBack = useCallback(() => goBack(router, rollHomePath()), [router]);
  return (
    <div className="bg-background relative flex flex-1 flex-col overflow-hidden">
      <PlaceProfileSkeleton onBack={onBack} />
    </div>
  );
}

/** The in-app slide-over (PlaceDetailModalShell): PlaceTopBar's silhouette
 *  with its chevron live (a slow load can be dismissed), then the grey
 *  scroller with the body silhouette. */
export function PlaceSlideOverSkeleton() {
  const close = useSlideOverClose();
  return (
    <>
      <PlaceTopBarSkeleton onBack={close} />
      <div className="scrollbar-thin-dark bg-background min-h-0 flex-1 overflow-y-auto">
        <PlaceDetailBodySkeleton />
      </div>
    </>
  );
}

// ── Reservation ──────────────────────────────────────────────────────────

/** ReservationDetailBody (MESITA-4097): one ticket panel (the header with
 *  photo, place, day and table size, the time large, the state; the
 *  stepper; the Reference row), then View place, Reschedule and Cancel. The
 *  route's loading.tsx draws it, and so does reservation-detail-fetch while
 *  the row is fetched, so the two placeholders are one. */
export function ReservationBodySkeleton() {
  return (
    <div className="flex flex-col gap-4 px-5 pt-5 pb-8">
      <span className="sr-only">Loading reservation</span>
      {/* ONE TICKET PANEL, as the page (MESITA-5215; MESITA-5319): the
          TicketHeader's bones (photo, place, day, time, state), the stepper,
          and the Reference row at its foot. Then the actions. */}
      <div aria-hidden className={cn(PANEL_CLASS, "flex flex-col gap-4 p-4")}>
        <div>
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="flex-1">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="mt-2 h-4 w-36" />
            </div>
          </div>
          <Skeleton className="mt-4 h-10 w-36" />
          <Skeleton className="mt-2 h-4 w-20" />
        </div>
        <div className="flex items-center gap-1.5">
          {RESERVATION_FLOW.map((step) => (
            <div key={step} className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-1 rounded-full" />
              <div className="type-label flex h-[1lh] items-center">
                <Skeleton className="h-2.5 w-3/4" />
              </div>
            </div>
          ))}
        </div>
        <div className="border-border -mx-4 -mb-4 flex min-h-11 items-center justify-between gap-3 border-t px-4 text-sm">
          <span className="text-muted-foreground">Reference</span>
          <Skeleton className="h-3.5 w-20" />
        </div>
      </div>

      <div aria-hidden className={cn(PANEL_CLASS, "divide-border flex flex-col divide-y")}>
        {["w-20", "w-24", "w-32"].map((w) => (
          <div key={w} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-full" />
              <Skeleton className={cn("h-3.5", w)} />
            </span>
            <Skeleton className="h-3 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The intercepted reservation: the real ReservationDetailModalShell (live
 *  Back, "Reservation") around the body silhouette, the same frame the fetch draws while it waits. */
export function ReservationSlideOverSkeleton() {
  return (
    <ReservationDetailModalShell>
      <ReservationBodySkeleton />
    </ReservationDetailModalShell>
  );
}

/** The hard-nav reservation (/reservation/[id]): the page's own frame
 *  (ReservationPageFrame: Screen's header with its live Back to Me ›
 *  Reservations, and its scroller), then the body silhouette. */
export function ReservationPageSkeleton() {
  return (
    <ReservationPageFrame>
      <ReservationBodySkeleton />
    </ReservationPageFrame>
  );
}
