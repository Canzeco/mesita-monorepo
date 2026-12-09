"use client";

import { useState, type ReactNode } from "react";
import { ChevronRight, Store } from "lucide-react";
import type { PlaceDetail } from "@mesita/place-profile";

import { PlaceDialog } from "./Dialog";
import { usePlaceCopy } from "./copy";
import { businessClaimHref, isMesitaPlaceId } from "./place-links";

// THE THREE DOTS (MESITA-4621; on the web since MESITA-6437): Claim this
// business, which opens Mesita Business, and Cancel. Mesita places only: a
// Google-only place has nothing to claim yet.

const ROW =
  "text-foreground hover:bg-muted/60 active:bg-muted flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left text-base font-semibold transition";

/** The dots' handler and the menu to mount beside the place. `onMore` is
 *  undefined for a place with no menu (not a Mesita place). */
export function usePlaceMoreMenu(place: PlaceDetail): {
  onMore: (() => void) | undefined;
  menu: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const t = usePlaceCopy();
  if (!isMesitaPlaceId(place.id)) return { onMore: undefined, menu: null };
  const close = () => setOpen(false);
  const menu = (
    <PlaceDialog open={open} onClose={close} ariaLabel={`${place.name}: ${t("moreOptions")}`}>
      <ul className="divide-border divide-y">
        <li>
          <a href={businessClaimHref(place.id)} target="_blank" rel="noopener" onClick={close} className={ROW}>
            <span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
              <Store className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block">{t("claim")}</span>
              <span className="text-muted-foreground block text-sm font-normal">{t("claimSub")}</span>
            </span>
            <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
          </a>
        </li>
        <li>
          <button
            type="button"
            onClick={close}
            className="text-muted-foreground hover:bg-muted/60 flex min-h-14 w-full items-center justify-center text-base font-semibold transition"
          >
            {t("cancel")}
          </button>
        </li>
      </ul>
    </PlaceDialog>
  );
  return { onMore: () => setOpen(true), menu };
}
