"use client";

import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  MINI_APP_STORE_URL,
  MINI_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { H2, H3, LEAD, WRAP } from "./look";
import { PhoneFrame } from "./PhoneFrame";
import { StoreButtons } from "./StoreButtons";

const T = "guest.apps.listing.two";

const APPS = [
  { app: "mesita", screen: "home", apple: APP_STORE_URL, play: PLAY_STORE_URL },
  {
    app: "mini",
    screen: "wallet",
    apple: MINI_APP_STORE_URL,
    play: MINI_PLAY_STORE_URL,
  },
] as const;

/** THE TWO APPS A CUSTOMER HAS, each on its phone, and why there are two.
 *  Mini names no other app, so these pages are where a customer reads it.
 *  For Businesses shows no store button: the apps are not the owner's. */
export function TwoApps({ kind }: { kind: "consumer" | "business" }) {
  const t = useT();
  return (
    <section
      id="two-apps"
      className="bg-ds-page mt-[52px] scroll-mt-14 py-[72px] lg:mt-[88px] lg:scroll-mt-[72px] lg:py-28"
      data-guest-two-apps
    >
      <div className={cn(WRAP, "text-center")}>
        <h2 className={H2}>{t(`${T}.${kind}.title`)}</h2>
        <p className={cn(LEAD, "mt-3.5 text-balance lg:mt-5")}>
          {t(`${T}.${kind}.line`)}
        </p>
        <div className="mx-auto mt-11 grid max-w-[900px] gap-16 lg:mt-16 lg:grid-cols-2 lg:gap-8 xl:gap-16">
          {APPS.map(({ app, screen, apple, play }) => (
            <div
              key={app}
              className="flex min-w-0 flex-col items-center gap-7 lg:gap-10"
              data-guest-app={app}
            >
              <div className="max-w-[380px] flex-1">
                <h3 className={H3}>{t(`${T}.${app}`)}</h3>
                <p className="text-ds-muted mt-2 text-balance">
                  {t(`${T}.${kind}.${app}`)}
                </p>
                {kind === "consumer" && (apple || play) ? (
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <StoreButtons apple={apple} play={play} />
                  </div>
                ) : null}
              </div>
              <PhoneFrame
                screen={screen}
                className="[--u:6.8px] lg:[--u:8.4px]"
              />
            </div>
          ))}
        </div>
        <div className="mx-auto mt-16 grid max-w-[900px] gap-2.5 text-left lg:mt-[104px] lg:grid-cols-[220px_1fr] lg:gap-8">
          <h3 className={H3}>{t(`${T}.${kind}.whyTitle`)}</h3>
          <p className="text-ds-muted text-pretty lg:mt-0.5">
            {t(`${T}.${kind}.why`)}
          </p>
        </div>
      </div>
    </section>
  );
}
