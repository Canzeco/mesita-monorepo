"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  LIVE_STORES,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { Hero } from "../pitch/Hero";
import { PAGE, PINK_BUTTON } from "../pitch/look";
import { NearbyMap } from "../pitch/NearbyMap";
import { Questions } from "../pitch/Questions";
import { Scene } from "../pitch/Scene";
import { CreditCards, TableCall } from "../pitch/scenes";
import { StoreButtons } from "../pitch/StoreButtons";
import { TwoApps } from "../pitch/TwoApps";
import { routeHref } from "../routes";

// /consumer-app, FOR CONSUMERS (MESITA-6889; redrawn in MESITA-8114): the app
// on a phone, Discounts, Reservations and Discovery each with its picture,
// the two apps, the questions. Discovery comes last: the reason to come is
// what buying ahead gives (MESITA-8107).

const L = "guest.apps.listing";

export function ConsumersPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-app-page>
      <Hero
        title={t("guest.apps.consumerLine")}
        line={t(
          LIVE_STORES.length
            ? `${L}.consumerHeader`
            : "guest.apps.consumerWhere",
        )}
        screen="place"
      >
        <Link href={routeHref("discover")} className={PINK_BUTTON}>
          {t("guest.apps.seePlaces")}
        </Link>
        <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
      </Hero>
      <Scene
        title={t(`${L}.save.title`)}
        line={t(`${L}.save.line`)}
        label={t(`${L}.scenes.cards`)}
      >
        <CreditCards />
      </Scene>
      <Scene
        title={t(`${L}.book.title`)}
        line={t(`${L}.book.line`)}
        words="right"
        label={t(`${L}.scenes.call`)}
      >
        <TableCall />
      </Scene>
      <Scene
        title={t(`${L}.find.title`)}
        line={t(`${L}.find.line`)}
        words="top"
        label={t(`${L}.scenes.map`)}
      >
        <NearbyMap />
      </Scene>
      <TwoApps kind="consumer" />
      <Questions page="consumer" />
    </div>
  );
}
