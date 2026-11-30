"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { goBack } from "@/lib/navigate";

// The Offers page's own placeholder (MESITA-4379), where OffersPageBody
// draws: the one-line header (photo and name in bones), then a white card per
// offer on the grey ground (MESITA-5254). The Loyalty Card band and two
// hairlined boxes before (MESITA-4631), long after the page dropped them.

const BONE = "bg-muted rounded-full";

/** One offer's card (MESITA-5254): the badge, three lines, the stepper. */
function OfferCardBone() {
  return (
    <div className="bg-card flex shrink-0 items-center gap-3 rounded-2xl p-3">
      <div className="bg-muted h-16 w-[72px] shrink-0 rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className={`${BONE} h-4 w-40`} />
        <div className={`${BONE} h-3.5 w-28`} />
        <div className={`${BONE} h-3.5 w-20`} />
      </div>
      <div className="bg-muted h-9 w-24 shrink-0 rounded-full" />
    </div>
  );
}

export default function PlaceOffersLoading() {
  const router = useRouter();
  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col overflow-hidden" aria-busy>
      <header className="bg-card border-border flex h-14 shrink-0 items-center gap-1 border-b px-1.5">
        <button
          type="button"
          aria-label="Back"
          onClick={() => goBack(router)}
          className="text-foreground flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
        </button>
        <div className="bg-muted h-8 w-8 shrink-0 rounded-full" />
        <div className={`${BONE} ml-1.5 h-4 w-40`} />
      </header>
      <div className="bg-muted flex flex-1 flex-col gap-3 px-4 pt-3">
        <OfferCardBone />
        <OfferCardBone />
        <OfferCardBone />
      </div>
      <p role="status" className="sr-only">
        Loading offers
      </p>
    </div>
  );
}
