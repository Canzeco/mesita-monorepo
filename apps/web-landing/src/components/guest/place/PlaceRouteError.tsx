"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { usePlaceCopy } from "./copy";
import { goBack } from "./nav";
import { PlaceLayer } from "./PlaceLayer";

// A PLACE THAT COULDN'T BE READ (MESITA-4917):
// a failed consumer-place-get that is not a 404. The place screen hides the
// bottom bar, so this one has Back, and Try again.
export function PlaceRouteError({ retry }: { retry: () => void }) {
  const router = useRouter();
  const t = usePlaceCopy();
  return (
    <PlaceLayer>
      <header className="bg-card flex h-14 shrink-0 items-center px-2">
        <button
          type="button"
          onClick={() => goBack(router, "/discover")}
          aria-label={t("back")}
          className="text-foreground hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full transition"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
        </button>
      </header>
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center"
        role="alert"
      >
        <p className="text-foreground text-base font-semibold">
          {t("errorTitle")}
        </p>
        <p className="text-muted-foreground text-[15px]/5">{t("errorLine")}</p>
        <button
          type="button"
          onClick={retry}
          className="bg-foreground text-background mt-2 h-11 rounded-full px-6 text-[15px]/5 font-semibold"
        >
          {t("tryAgain")}
        </button>
      </div>
    </PlaceLayer>
  );
}
