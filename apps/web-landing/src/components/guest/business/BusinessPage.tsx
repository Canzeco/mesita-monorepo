"use client";

import { BUSINESS_URL } from "@/components/landing/urls";
import { useT } from "@/i18n/useT";
import {
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
} from "@/lib/app-stores";
import { BUSINESS_APP_OPEN } from "@/lib/business-app-open";
import { Hero } from "../pitch/Hero";
import { PAGE, PINK_BUTTON } from "../pitch/look";
import { Questions } from "../pitch/Questions";
import { Scene } from "../pitch/Scene";
import { CapitalKitchen, PlaceProfile, Prepayment } from "../pitch/scenes";
import { StoreButtons } from "../pitch/StoreButtons";
import { TwoApps } from "../pitch/TwoApps";

// /business-portal, FOR BUSINESSES (MESITA-6889; redrawn in MESITA-8114):
// Mesita Business on a phone, Discovery, Prepayments and Capital each with
// its picture, the two apps a place's customers have, the questions.
//
// Capital is not built, so it says so ("Not available yet"); it is a
// purchase, so its words never say credit, lend or loan. While the Business
// phone app is not in the stores (MESITA-7225) the one button is "Open Mesita
// for Businesses" (never "portal" or "web", MESITA-7384) and the page never
// prints its address (MESITA-7297).

const L = "guest.apps.listing";

export function BusinessPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-business>
      <Hero
        title={t("guest.apps.businessLine")}
        line={t(`${L}.${BUSINESS_APP_OPEN ? "businessHeader" : "businessWeb"}`)}
        screen="business"
      >
        <a href={BUSINESS_URL} className={PINK_BUTTON}>
          {t(
            BUSINESS_APP_OPEN
              ? "guest.apps.platform.web"
              : "guest.apps.openPortal",
          )}
        </a>
        {BUSINESS_APP_OPEN ? (
          <StoreButtons
            apple={BUSINESS_APP_STORE_URL}
            play={BUSINESS_PLAY_STORE_URL}
          />
        ) : null}
      </Hero>
      <Scene
        title={t(`${L}.discovery.title`)}
        line={t(`${L}.discovery.line`)}
        label={t(`${L}.scenes.profile`)}
      >
        <PlaceProfile />
      </Scene>
      <Scene
        title={t(`${L}.prepaid.title`)}
        line={t(`${L}.prepaid.line`)}
        words="right"
        label={t(`${L}.scenes.payment`)}
      >
        <Prepayment />
      </Scene>
      <Scene
        title={t(`${L}.advance.title`)}
        line={t(`${L}.advance.line`)}
        note={t(`${L}.advance.badge`)}
        words="top"
        label={t(`${L}.scenes.capital`)}
      >
        <CapitalKitchen />
      </Scene>
      <TwoApps kind="business" />
      <Questions page="business" />
    </div>
  );
}
