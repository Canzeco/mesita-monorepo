"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Crown, Store } from "lucide-react";
import type { PlaceDetail } from "@mesita/place-profile";

import { isMesitaPlaceId } from "@/lib/place-route";

import { GHOST } from "../modal/parts";
import { PlaceDialog } from "./Dialog";
import { usePlaceCopy } from "./copy";
import { businessClaimHref, placeUpgradePath } from "./place-links";

// THE THREE DOTS (MESITA-4621) AND THE CLAIM TILE (MESITA-7221): Claim this
// business, Upgrade to Premier, and Cancel. Both rows always show
// (MESITA-6904, Pato 2026-12-14: the profile already exists, so upgrading and
// claiming are two different things): the web has no session, so the place
// read's `can_upgrade` says nothing here. Upgrade opens the place's Upgrade
// page, which sells a year of Premier with no sign-in, or says the
// place is already upgraded (claimed and Premier, MESITA-7144). Claim opens Mesita Business.
// Mesita places only: a Google-only place has nothing to claim or upgrade yet.
// The look is the Design canvas's (MESITA-6948): the place's name on top, a
// row per action with its tile and chevron, a grey Cancel.

const ROW =
  "flex w-full items-center gap-3.5 border-t border-[#ececea] px-[18px] py-3.5 text-left transition outline-none hover:bg-[#f6f6f4] focus-visible:bg-[#f6f6f4]";
const TILE = "flex size-10 shrink-0 items-center justify-center rounded-xl";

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
      <p className="truncate px-[18px] pt-[18px] pb-2.5 text-base font-extrabold">{place.name}</p>
      <ul>
        <li>
          <a href={businessClaimHref(place.id)} target="_blank" rel="noopener" onClick={close} className={ROW}>
            <span className={`${TILE} bg-[#f2f2f0] text-[#171717]`}>
              <Store className="size-[19px]" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold">{t("claim")}</span>
              <span className="block text-[13px] font-normal text-[#5c5c5c]">{t("claimSub")}</span>
            </span>
            <ChevronRight className="size-[18px] shrink-0 text-[#b8b8b4]" strokeWidth={2.2} aria-hidden />
          </a>
        </li>
        <li>
          <button
            type="button"
            onClick={() => {
              close();
              router.push(placeUpgradePath(placeRef));
            }}
            className={ROW}
          >
            <span className={`${TILE} bg-[#fff4d6] text-[#a86b00]`}>
              <Crown className="size-[19px]" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold">{t("upgrade")}</span>
              <span className="block text-[13px] font-normal text-[#5c5c5c]">{t("upgradeSub")}</span>
            </span>
            <ChevronRight className="size-[18px] shrink-0 text-[#b8b8b4]" strokeWidth={2.2} aria-hidden />
          </button>
        </li>
      </ul>
      <div className="border-t border-[#ececea] px-[18px] pt-2.5 pb-[18px]">
        <button type="button" onClick={close} className={GHOST}>
          {t("cancel")}
        </button>
      </div>
    </PlaceDialog>
  );
  return { onMore: () => setOpen(true), menu };
}
