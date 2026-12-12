"use client";

import { useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import { PhotoPage } from "../PhotoPage";

// THE REFERRALS PAGE (MESITA-6712; one photo since MESITA-6804): a restaurant
// at dusk, its owner at the door, then what you earn, the deal, and that the
// code lives in the app (the web signs no one in).
export function ReferralsPage() {
  const t = useT();
  const where = t("guest.referralsDialog.where");
  return (
    <PhotoPage
      photo="/guest/referrals.webp"
      title={t("home.banner.refTitle")}
      line={LIVE_STORES.length > 0 ? `${t("guest.referralsDialog.deal")} ${where}` : t("guest.referralsDialog.deal")}
      soon={t("guest.referralsDialog.whereSoon")}
      bar={false}
      data-guest-referrals
    />
  );
}
