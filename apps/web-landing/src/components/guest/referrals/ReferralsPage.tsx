"use client";

import { Gift } from "lucide-react";

import { useT } from "@/i18n/useT";
import { AppQr } from "../AppQr";
import { StoreBoxes } from "../AppDownload";
import { BrandHeader } from "../BrandHeader";

// THE REFERRALS PAGE (MESITA-6712): what the Referrals modal said
// (MESITA-6664), as a page in the Consumers page's look — a pink pill, the
// title, the deal, where the code lives, the two stores, then the QR. The
// code itself lives in the app (the web signs no one in).
export function ReferralsPage() {
  const t = useT();
  return (
    <div className="guest-web flex flex-1 flex-col bg-white text-[#141414]" data-guest-referrals>
      <BrandHeader className="md:hidden" />
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-12 px-5 pt-10 pb-14 md:px-10 md:pt-20">
        <section className="flex max-w-[640px] flex-col gap-5">
          <span className="inline-flex h-9 w-fit items-center gap-2 rounded-full bg-[#ffe4ec] px-4 text-sm font-bold text-[#bb0056]">
            <Gift className="h-4 w-4" strokeWidth={2.2} aria-hidden />
            {t("home.banner.refEyebrow")}
          </span>
          <h1 className="text-[40px] leading-none font-extrabold tracking-[-0.04em] md:text-[60px]">
            {t("home.banner.refTitle")}
          </h1>
          <p className="text-lg leading-[1.45] text-[#5d5d5d] md:text-xl">{t("guest.referralsDialog.deal")}</p>
          <p className="text-[15px] font-semibold">{t("guest.referralsDialog.where")}</p>
          <StoreBoxes light className="grid gap-2 md:grid-cols-2 md:gap-3" />
        </section>
        <section className="hidden flex-col items-center gap-3 rounded-[16px] border border-[#ebebeb] p-8 text-center md:flex">
          <AppQr size={168} />
          <p className="text-muted-foreground text-[15px]">{t("guest.apps.scan")}</p>
        </section>
      </div>
    </div>
  );
}
