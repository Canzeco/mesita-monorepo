"use client";

import { ChevronRight, Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { Accent, AppListing } from "./AppListing";
import { PhotoPage } from "./PhotoPage";

// /app, THE CONSUMERS PAGE: the menus' Consumer App and the one address the
// QR points at, drawn by AppListing since MESITA-6889. The photo page under a
// link's hand-off or a Referrals code stays here.
//
// The store boxes live on in the Get the app modal (app/AppDialogs). Until a
// store address is set (lib/app-stores.ts, MESITA-6620; Pato sets it on launch
// day, MESITA-6443) a box links nothing; it never says Soon (MESITA-6828,
// Pato: the app reads as available everywhere). Set, it
// links its store and names it in plain text ("Download on the App Store",
// "Get it on Google Play"); the official badge files come on launch day.

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

/** One store on the plum band: a white hairline box, a chevron once the
 *  store is live. */
function StoreBox({
  name,
  line,
  href,
}: {
  name: string;
  line: string;
  href?: string;
}) {
  const className =
    "flex min-h-16 items-center gap-3 rounded-[10px] border border-white/30 bg-white/10 px-3.5 py-2.5 text-white";
  const inner: ReactNode = (
    <>
      <Smartphone
        className="h-[22px] w-[22px] shrink-0"
        strokeWidth={2}
        aria-hidden
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{name}</span>
        <span className="text-[13px] text-white/85">{line}</span>
      </span>
      {href ? (
        <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden />
      ) : null}
    </>
  );
  if (!href)
    return (
      <span
        role="link"
        aria-disabled="true"
        className={className}
        data-store-button
      >
        {inner}
      </span>
    );
  return (
    <a
      href={href}
      className={`${className} ${FOCUS} transition hover:border-white focus-visible:ring-white focus-visible:ring-offset-[var(--brand-pink-950)]`}
      data-store-button
    >
      {inner}
    </a>
  );
}

/** The two stores, for the app modals' plum top (AppDialogs, MESITA-6664). */
export function StoreBoxes({
  className,
  app = "mesita",
}: {
  className?: string;
  /** Which app's stores: Mesita (the guest's) or Mesita Business (MESITA-6841). */
  app?: "mesita" | "business";
}) {
  const t = useT();
  const business = app === "business";
  const ios = business ? BUSINESS_APP_STORE_URL : APP_STORE_URL;
  const play = business ? BUSINESS_PLAY_STORE_URL : PLAY_STORE_URL;
  return (
    <div className={className}>
      <StoreBox
        name={t(business ? "guest.apps.businessIphone" : "guest.apps.iphone")}
        line={t(ios ? "guest.apps.appStore" : "guest.apps.appStoreLine")}
        href={ios || undefined}
      />
      <StoreBox
        name={t(business ? "guest.apps.businessAndroid" : "guest.apps.android")}
        line={t(play ? "guest.apps.playStore" : "guest.apps.playStoreLine")}
        href={play || undefined}
      />
    </div>
  );
}

/** The Consumers page. Under a link's hand-off or a Referrals code
 *  (`embedded`) it is the photo alone (PhotoPage); at /app it is the app
 *  listing (AppListing, MESITA-6889). */
export function AppDownload({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  if (!embedded) return <AppListing kind="consumer" />;
  return (
    <PhotoPage
      photo="/guest/consumers.webp"
      title={<Accent text={t("guest.apps.consumerLine")} />}
      line={t("guest.apps.consumerWhere")}
      soon={t("guest.apps.soonLine")}
      bar
      embedded
      data-guest-app
    />
  );
}
