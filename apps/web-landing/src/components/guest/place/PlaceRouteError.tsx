"use client";

import { buttonLook } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import { ChevronLeft, X } from "lucide-react";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { useInSlideOver } from "../overlay/SlideOverShell";

import { usePlaceCopy } from "./copy";
import { goBack } from "./nav";
import { PlaceLayer } from "./PlaceLayer";

// A PLACE THAT COULDN'T BE READ (MESITA-4917):
// a failed consumer-place-get that is not a 404. The place screen covers the
// menu, so this one has Back, and Try again. In the wide window Back is the
// place's round close at the top right, where the place would have it.
export function PlaceRouteError({ retry }: { retry: () => void }) {
  const router = useRouter();
  const t = usePlaceCopy();
  const words = useT();
  const wide = useInSlideOver();
  return (
    <PlaceLayer>
      <header className="bg-card flex h-14 shrink-0 items-center px-2">
        <button
          type="button"
          onClick={() => goBack(router, "/discover")}
          className={cn(
            "text-foreground hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full transition",
            wide && "lg:bg-muted lg:ml-auto",
          )}
        >
          <ChevronLeft
            className={cn("h-6 w-6", wide && "lg:hidden")}
            strokeWidth={2.25}
            aria-hidden
          />
          <span className={cn("sr-only", wide && "lg:hidden")}>
            {t("back")}
          </span>
          {wide ? (
            <>
              <X
                className="hidden h-5 w-5 lg:block"
                strokeWidth={2.25}
                aria-hidden
              />
              <span className="lg:sr-only hidden lg:block">
                {words("common.label.close")}
              </span>
            </>
          ) : null}
        </button>
      </header>
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center"
        role="alert"
      >
        <p className="text-foreground text-ds-callout font-semibold">
          {t("errorTitle")}
        </p>
        <p className="text-muted-foreground text-ds-subhead">{t("errorLine")}</p>
        <button
          type="button"
          onClick={retry}
          className={buttonLook("primary", { className: "mt-2" })}
        >
          {t("tryAgain")}
        </button>
      </div>
    </PlaceLayer>
  );
}
