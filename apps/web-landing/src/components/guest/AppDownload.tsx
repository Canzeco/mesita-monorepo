"use client";

import {
  CalendarCheck,
  ChevronRight,
  Compass,
  Gift,
  type LucideIcon,
  Smartphone,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  LIVE_STORES,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { AppQr } from "./AppQr";
import { PhoneApps } from "./PhoneApps";
import { PhotoPage } from "./PhotoPage";

// /app, THE CONSUMERS PAGE: the menu's Consumers row, the phone's App tab and
// the one address the QR points at. One photo with the words on it since
// MESITA-6804 (PhotoPage). Since MESITA-6812 the page scrolls on past the
// photo, on the same black: what the app does in four parts, then Get the
// app, the QR large (from md; a phone has none) with the note or the live
// stores' buttons, then Terms · Privacy on a phone.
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

const FEATURES: readonly { key: string; Icon: LucideIcon }[] = [
  { key: "find", Icon: Compass },
  { key: "book", Icon: CalendarCheck },
  { key: "save", Icon: Wallet },
  { key: "gift", Icon: Gift },
];

/** What the app does: four parts, the hero's line spelled out. */
function Features() {
  const t = useT();
  return (
    <section
      className="px-5 pt-14 pb-12 md:px-10 md:pt-24 md:pb-16 lg:px-14"
      data-app-features
    >
      <p className="text-sm font-bold tracking-[0.12em] text-[var(--brand-pink-300)] uppercase">
        {t("guest.apps.more.eyebrow")}
      </p>
      <h2 className="mt-3 max-w-[720px] text-[32px] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance md:text-[44px] lg:text-[52px]">
        {t("guest.apps.more.title")}
      </h2>
      <ul className="mt-8 grid gap-3 md:mt-12 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
        {FEATURES.map(({ key, Icon }) => (
          <li
            key={key}
            className="flex flex-col gap-3 rounded-[20px] border border-white/10 bg-white/[0.06] p-5 md:gap-4 md:p-6"
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-[var(--brand-pink-400)]/15 text-[var(--brand-pink-300)]">
              <Icon className="size-[22px]" strokeWidth={2} aria-hidden />
            </span>
            <h3 className="text-xl font-bold tracking-[-0.02em]">
              {t(`guest.apps.more.${key}.title`)}
            </h3>
            <p className="text-[15px] leading-[1.5] text-pretty text-white/70 md:text-base">
              {t(`guest.apps.more.${key}.body`)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Get the app: the QR large on a plum card from md, the note or the live
 *  stores' buttons beside it. */
function GetTheApp() {
  const t = useT();
  const live = LIVE_STORES.length > 0;
  return (
    <section
      id="get-app"
      className="px-5 pb-10 md:px-10 md:pb-16 lg:px-14"
      data-app-get
    >
      <div className="flex flex-col gap-8 overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,var(--brand-pink-800),var(--brand-pink-950))] p-6 md:flex-row md:items-center md:justify-between md:gap-12 md:p-10 lg:p-14">
        <div className="flex min-w-0 flex-col gap-3 md:gap-4">
          <h2 className="text-[32px] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance md:text-[44px] lg:text-[52px]">
            {t("guest.getApp.button")}
          </h2>
          <p className="max-w-[520px] text-[17px] leading-[1.45] text-pretty text-white/85 md:text-lg">
            {t("guest.apps.more.getLine")}
          </p>
          {live ? (
            <div className="mt-2 flex flex-wrap gap-3">
              {LIVE_STORES.map((store) => (
                <a
                  key={store.id}
                  href={store.href}
                  className="flex h-12 items-center justify-center rounded-full bg-white px-6 text-base font-bold whitespace-nowrap text-[#141414] transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-950)]"
                  data-store-button
                >
                  {t(`guest.apps.${store.id}`)}
                </a>
              ))}
            </div>
          ) : (
            <p className="mt-1 inline-flex w-fit items-center gap-2.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold">
              <span
                aria-hidden
                className="size-2 rounded-full bg-[var(--brand-pink-300)]"
              />
              {t("guest.apps.soonLine")}
            </p>
          )}
        </div>
        <div className="hidden shrink-0 flex-col items-center gap-3 md:flex">
          <AppQr size={200} className="rounded-[24px] border-0 p-5" />
          <p className="text-sm font-semibold text-white/85">
            {t("guest.getApp.scan")}
          </p>
        </div>
      </div>
    </section>
  );
}

/** Terms · Privacy at the page's foot on a phone; from md they live in the
 *  side menu (shell/TopBar). */
function PhoneLegal() {
  const t = useT();
  return (
    <nav
      aria-label={t("guest.apps.mesita")}
      className="mx-5 mb-4 flex items-center gap-1 border-t border-white/15 pt-1 md:hidden"
    >
      {(["terms", "privacy"] as const).map((page, i) => (
        <Fragment key={page}>
          {i > 0 ? (
            <span aria-hidden className="text-white/35">
              ·
            </span>
          ) : null}
          <Link
            href={`/${page}`}
            className="flex min-h-11 items-center rounded px-1 text-[13px] text-white/60 outline-none first:-ml-1 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
          >
            {t(`guest.apps.${page}`)}
          </Link>
        </Fragment>
      ))}
    </nav>
  );
}

/** The Consumers page (MESITA-6804, MESITA-6812): friends at dinner, the
 *  title, what the app does in one line, the QR; then, scrolling, the four
 *  parts and Get the app. `embedded` (under a link's hand-off or a Referrals
 *  code) is the photo alone. */
export function AppDownload({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  const page = (
    <PhotoPage
      photo="/guest/consumers.webp"
      title={t("guest.apps.heroTitle")}
      line={`${t("guest.apps.heroLine")} ${t("guest.apps.whereLine")}`}
      soon={t("guest.apps.soonLine")}
      bar
      embedded={embedded}
      data-guest-app
    >
      {embedded ? null : (
        <div className="bg-[#141414] text-white">
          <Features />
          <GetTheApp />
          <PhoneLegal />
        </div>
      )}
    </PhotoPage>
  );
  if (embedded) return page;
  // On a phone the two apps share the screen as two cards (MESITA-6850);
  // from md the photo page as before.
  return (
    <>
      <PhoneApps />
      <div className="hidden md:block">{page}</div>
    </>
  );
}
