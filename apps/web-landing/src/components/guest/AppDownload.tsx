"use client";

import { useT } from "@/i18n/useT";
import { PhotoPage } from "./PhotoPage";

/** The app's photo under a link's hand-off (AppHandoff) or a Referrals code
 *  (ReferralCodeView). The app's own words are on the Mesita page
 *  (mesita/MesitaPage). */
export function AppDownload() {
  const t = useT();
  return (
    <PhotoPage
      photo="/guest/consumers.webp"
      title={t("guest.apps.consumerLine")}
      line={t("guest.apps.consumerWhere")}
      soon={t("guest.apps.soonLine")}
      bar
      embedded
      data-guest-app
    />
  );
}
