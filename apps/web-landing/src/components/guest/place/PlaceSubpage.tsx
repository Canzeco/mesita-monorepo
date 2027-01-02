"use client";

import { useCallback, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";

import { usePlaceCopy } from "./copy";
import { goBack } from "./nav";
import { PlaceLayer } from "./PlaceLayer";
import { placeHref } from "@/lib/place-route";

/** A place sub-page (MESITA-4111): Back, the
 *  title, the place's name under it, then the body. Contact and a menu file
 *  wear it. Like the place, it is a full screen below md; in the wide window
 *  each body keeps its own reading width, centred (MESITA-8176). */
export function PlaceSubpage({
  title,
  placeName,
  placeRef,
  children,
  fill = false,
}: {
  title: string;
  placeName: string;
  placeRef: string;
  children: ReactNode;
  /** The body fills the screen (the menu viewer). */
  fill?: boolean;
}) {
  const router = useRouter();
  const t = usePlaceCopy();
  const back = useCallback(
    () => goBack(router, placeHref(placeRef)),
    [router, placeRef],
  );
  return (
    <PlaceLayer>
      <header className="bg-card relative flex h-14 shrink-0 items-center px-2">
        <button
          type="button"
          onClick={back}
          aria-label={t("back")}
          className="text-foreground hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
        </button>
        <h1 className="pointer-events-none absolute inset-x-14 truncate text-center text-ds-callout font-semibold">
          {title}
        </h1>
      </header>
      <p className="text-muted-foreground shrink-0 truncate px-4 pt-2 pb-1 text-center text-ds-caption-1">
        {placeName}
      </p>
      <div
        className={cn(
          "min-h-0 flex-1",
          fill ? "flex flex-col overflow-hidden" : "overflow-y-auto",
        )}
      >
        {children}
      </div>
    </PlaceLayer>
  );
}
