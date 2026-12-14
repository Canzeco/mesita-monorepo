"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Rocket, Store } from "lucide-react";
import type { PlaceDetail } from "@mesita/place-profile";

import { PlaceDialog } from "./Dialog";
import { usePlaceCopy } from "./copy";
import { businessClaimHref, isMesitaPlaceId, placeUpgradePath } from "./place-links";

// THE THREE DOTS (MESITA-4621; on the web since MESITA-6437): Upgrade to
// Premier, Claim this business, and Cancel. Both rows always show
// (MESITA-6904, Pato 2026-12-14: the profile already exists, so upgrading and
// claiming are two different things): the web has no session, so the place
// read's `can_upgrade` says nothing here. Upgrade opens the place's Upgrade
// page, which sells a year of Premier with no sign-in, or says the owner
// manages the plan when the place is claimed. Claim opens Mesita Business.
// Mesita places only: a Google-only place has nothing to claim or upgrade yet.

const ROW =
  "text-foreground hover:bg-muted/60 active:bg-muted flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left text-base font-semibold transition";

/** The dots' handler and the menu to mount beside the place. `onMore` is
 *  undefined for a place with no menu (not a Mesita place). */
export function usePlaceMoreMenu(place: PlaceDetail, placeRef: string): {
  onMore: (() => void) | undefined;
  menu: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const t = usePlaceCopy();
  if (!isMesitaPlaceId(place.id)) return { onMore: undefined, menu: null };
  const close = () => setOpen(false);
  const menu = (
    <PlaceDialog open={open} onClose={close} ariaLabel={`${place.name}: ${t("moreOptions")}`}>
      <ul className="divide-border divide-y">
        <li>
          <button
            type="button"
            onClick={() => {
              close();
              router.push(placeUpgradePath(placeRef));
            }}
            className={ROW}
          >
            <span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
              <Rocket className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block">{t("upgrade")}</span>
              <span className="text-muted-foreground block text-sm font-normal">{t("upgradeSub")}</span>
            </span>
            <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
          </button>
        </li>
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
