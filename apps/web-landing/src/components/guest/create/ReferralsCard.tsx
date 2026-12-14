"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Gift } from "lucide-react";
import { useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import { routeHref } from "../routes";

// THE REFERRALS CARD ON CREATE (MESITA-6888, Pato 2026-12-13: "create a place
// that also contains the referrals on top", canvas Create a place with
// Referrals on top): a white card at the top of Create's photo, in place of
// MESITA-6886's Referrals block under the page. The referrals photo, "Earn
// 50%", the deal, and where the code lives (the web signs no one in). It
// opens /referrals, the full page.
export function ReferralsCard() {
  const t = useT();
  return (
    <Link
      href={routeHref("referrals")}
      className="flex w-full items-center gap-3 rounded-[20px] bg-white p-3 text-left text-[#141414] shadow-[0_8px_30px_rgba(0,0,0,0.28)] outline-none focus-visible:ring-2 focus-visible:ring-white md:max-w-[640px] md:gap-4 md:py-3.5 md:pr-[18px] md:pl-3.5"
      data-create-referrals
    >
      <Image
        src="/guest/referrals.webp"
        alt=""
        width={192}
        height={192}
        className="size-[72px] shrink-0 rounded-[14px] object-cover md:size-24"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2 text-[19px] font-extrabold tracking-[-0.02em] md:text-[22px]">
          <Gift className="size-5 shrink-0 text-[#940543]" strokeWidth={2.2} aria-hidden />
          {t("home.banner.refTitle")}
        </span>
        <span className="text-sm leading-[1.4] text-[#3d3d3d] md:text-[15px]">{t("guest.referralsDialog.deal")}</span>
        <span className="text-[13px] text-[#666666]">
          {LIVE_STORES.length > 0 ? t("guest.referralsDialog.where") : t("guest.referralsDialog.whereSoon")}
        </span>
      </span>
      <ChevronRight className="hidden size-5 shrink-0 md:block" strokeWidth={2} aria-hidden />
    </Link>
  );
}
