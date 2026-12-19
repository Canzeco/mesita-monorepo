"use client";

import Link from "next/link";
import { ChevronRight, Gift } from "lucide-react";
import { useT } from "@/i18n/useT";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { routeHref } from "../routes";

// THE REFERRALS PILL ON ADD (MESITA-6888, slimmed in MESITA-6898, Pato
// 2026-12-14: "make this page cleaner"): one white pill (MESITA-7450, on the
// white veil; it was dark glass) at the top of Add's photo, a pink gift, "Know restaurants not on Mesita?" and "Earn 50%". It
// links the Referrals page (MESITA-7099). On a phone
// the words are 13px and there is no chevron, so the line fits (MESITA-6899).
export function ReferralsCard() {
  const t = useT();
  // Closed (MESITA-7215): no pill.
  if (!REFERRALS_OPEN) return null;
  return (
    <Link
      href={routeHref("referrals")}
      className="inline-flex max-w-full items-center gap-2 rounded-full border border-black/10 bg-white py-1.5 pr-3 pl-1.5 text-left text-[#191116] transition outline-none hover:bg-[#f7f7f7] focus-visible:ring-2 focus-visible:ring-[#ff5c97] md:gap-3 md:pr-4"
      data-create-referrals
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#ff5c97] text-[#191116] md:size-9">
        <Gift className="size-4 md:size-[18px]" strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 truncate text-[13px] text-[#3a3238] md:text-[15px]">{t("home.banner.refLine")}</span>
      <span className="shrink-0 text-[13px] font-bold md:text-[15px]">{t("home.banner.refTitle")}</span>
      <ChevronRight className="hidden size-4 shrink-0 md:block" strokeWidth={2.4} aria-hidden />
    </Link>
  );
}
