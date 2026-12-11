"use client";

import type { ReactNode } from "react";
import { ArrowRight, Store } from "lucide-react";
import { useT } from "@/i18n/useT";
import { openAddPlace } from "../add/open-add-place";
import { openAppDialog } from "../app/open-app-dialogs";

/**
 * THE ONE BANNER THAT CLOSES EACH HOME BATCH (MESITA-6556, the web's copy of
 * the phone's `HomeBanner`), one black box since MESITA-6714 (Pato: "both
 * advices inside the same black box", no pink). Two rows split by a hairline:
 * - **Add your place** opens Add a place (`AddPlaceDialog`, MESITA-6500);
 * - **Earn 50%** opens the Referrals modal (AppDialogs, MESITA-6664).
 *
 * THE HEIGHT. Below `md` an invisible square in the left half sets a place
 * card's height (`PhoneRowCard`), as the phone's `PlaceCardHeight` does. From
 * `md` the box spans the grid and the rows sit side by side, at least 180px.
 *
 * Nearby and Popular only: Social has no banner (MESITA-6643).
 */
export function HomeBanner() {
  const t = useT();
  return (
    <li className="relative col-span-full list-none" data-home-banner>
      <div aria-hidden className="pointer-events-none grid grid-cols-2 opacity-0 md:hidden">
        <span className="block aspect-square w-full" />
      </div>
      <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[12px] bg-[#141414] text-white md:relative md:inset-auto md:min-h-[180px] md:flex-row">
        <Row
          eyebrow={t("home.banner.placeEyebrow")}
          title={t("home.banner.placeTitle")}
          icon={<Store className="h-[18px] w-[18px]" strokeWidth={2} />}
          onClick={() => openAddPlace()}
          data="place"
        />
        <span aria-hidden className="mx-4 h-px bg-white/20 md:mx-0 md:my-7 md:h-auto md:w-px" />
        <Row
          eyebrow={t("home.banner.refLine")}
          title={t("home.banner.refTitle")}
          icon={<ArrowRight className="h-[18px] w-[18px]" strokeWidth={2} />}
          onClick={() => openAppDialog("referrals")}
          data="referrals"
        />
      </div>
    </li>
  );
}

function Row(props: { eyebrow: string; title: string; icon: ReactNode; data: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={`${props.title}. ${props.eyebrow}`}
      className="focus-visible:ring-primary flex min-w-0 flex-1 items-center gap-3 px-4 text-left transition outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-inset active:bg-white/10 md:items-end md:gap-4 md:p-7"
      data-home-banner-tile={props.data}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-semibold text-white/70 md:text-[15px]">{props.eyebrow}</span>
        <span className="truncate text-2xl leading-tight font-bold md:mt-1.5 md:text-[32px] md:font-extrabold md:tracking-[-0.02em]">
          {props.title}
        </span>
      </span>
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#141414] md:h-12 md:w-12"
      >
        {props.icon}
      </span>
    </button>
  );
}
