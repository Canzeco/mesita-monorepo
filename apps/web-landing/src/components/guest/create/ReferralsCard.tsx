"use client";

import { ChevronRight, Gift } from "lucide-react";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";

// THE REFERRALS PILL ON ADD (MESITA-6888, slimmed in MESITA-6898, Pato
// 2026-12-14: "make this page cleaner"): one glass pill at the top of Add's
// photo, a wine gift, "Know restaurants not on Mesita?" and "Earn 50%". It
// opens the Referrals modal (MESITA-6900, Pato: "don't make a referral page,
// just make a modal"), which holds the deal and where the code lives. On a phone
// the words are 13px and there is no chevron, so the line fits (MESITA-6899).
export function ReferralsCard() {
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openAppDialog("referrals")}
      className="inline-flex cursor-pointer max-w-full items-center gap-2 rounded-full border border-white/25 bg-black/35 py-1.5 pr-3 pl-1.5 text-left text-white backdrop-blur-md transition outline-none hover:bg-black/50 focus-visible:ring-2 focus-visible:ring-white md:gap-3 md:pr-4"
      data-create-referrals
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#940543] md:size-9">
        <Gift className="size-4 md:size-[18px]" strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 truncate text-[13px] text-white/85 md:text-[15px]">{t("home.banner.refLine")}</span>
      <span className="shrink-0 text-[13px] font-bold md:text-[15px]">{t("home.banner.refTitle")}</span>
      <ChevronRight className="hidden size-4 shrink-0 md:block" strokeWidth={2.4} aria-hidden />
    </button>
  );
}
