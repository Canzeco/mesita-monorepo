"use client";

import Link from "next/link";
import { BadgePercent, ChevronRight, Gift, Globe2, Smartphone, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { BrandHeader } from "./BrandHeader";
import { AppQr } from "./AppQr";

// /app, EVERY MESITA APP (MESITA-6485, Pato 2026-12-09: "in the app page you
// mention all the links for the app both consumer and for businesses"): the
// menu's App tab and the one address the QR points at. Redrawn in
// MESITA-6659 (Pato on the grey list of rows: "this looks like shit"):
//
//   (MESITA-6712 redrew it as the Consumers page, white; MESITA-6718 drew
//   it like the Create page: centred, the QR and the stores in one card.)
//
// Until a store address is set (lib/app-stores.ts, MESITA-6620; Pato sets
// it on launch day, MESITA-6443) a store box wears a white Soon pill and
// links nothing. Set, the box links its store and its line names it in plain
// text ("Download on the App Store", "Get it on Google Play"); the official
// badge files come on launch day. From md the QR sits beside the stores, for
// a phone to scan.

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

/** One store on the plum band: a white hairline box, a white Soon pill
 *  until the store is live. */
function StoreBox({ name, line, href, soon, light }: { name: string; line: string; href?: string; soon: string; light?: boolean }) {
  const className = light
    ? "flex min-h-16 items-center gap-3 rounded-[12px] border border-[#e5e5e5] bg-white px-4 py-2.5 text-[#141414]"
    : "flex min-h-16 items-center gap-3 rounded-[10px] border border-white/30 bg-white/10 px-3.5 py-2.5 text-white";
  const inner: ReactNode = (
    <>
      <Smartphone className="h-[22px] w-[22px] shrink-0" strokeWidth={2} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{name}</span>
        <span className={light ? "text-[13px] text-[#5d5d5d]" : "text-[13px] text-white/85"}>{line}</span>
      </span>
      {href ? (
        <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden />
      ) : (
        <span className={light ? "rounded-full bg-[#141414] px-2.5 py-1 text-xs font-bold whitespace-nowrap text-white" : "rounded-full bg-white px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[var(--brand-pink-950)]"}>
          {soon}
        </span>
      )}
    </>
  );
  if (!href)
    return (
      <span role="link" aria-disabled="true" className={className} data-store-button>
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

/** The two stores, for the plum band here and the Get the app and Referrals
 *  modals (AppDialogs, MESITA-6664). */
export function StoreBoxes({ className, light }: { className?: string; light?: boolean }) {
  const t = useT();
  const soon = t("guest.apps.soon");
  return (
    <div className={className}>
      <StoreBox
        name={t("guest.apps.iphone")}
        line={t(APP_STORE_URL ? "guest.apps.appStore" : "guest.apps.appStoreLine")}
        href={APP_STORE_URL || undefined}
        soon={soon}
        light={light}
      />
      <StoreBox
        name={t("guest.apps.android")}
        line={t(PLAY_STORE_URL ? "guest.apps.playStore" : "guest.apps.playStoreLine")}
        href={PLAY_STORE_URL || undefined}
        soon={soon}
        light={light}
      />
    </div>
  );
}

/** The four things the app does (MESITA-6712, Pato 2026-12-11: "Global
 *  Discovery. Reservations Agent. Visit Discounts. Send Gifts … as four value
 *  propositions"): each a coloured icon square, a name, one line. */
const VALUES = [
  { key: "discovery", Icon: Globe2, bg: "#e8f0ff", fg: "#2f5fb3" },
  { key: "agent", Icon: Sparkles, bg: "#f3f0ff", fg: "#5b3fd6" },
  { key: "discounts", Icon: BadgePercent, bg: "#e6f9ef", fg: "#0f8a4b" },
  { key: "gifts", Icon: Gift, bg: "#ffe4ec", fg: "#bb0056" },
] as const;

export function AppDownload() {
  const t = useT();
  const link =
    "text-muted-foreground hover:text-foreground focus-visible:ring-primary flex min-h-11 items-center rounded text-sm font-semibold outline-none focus-visible:ring-2";
  return (
    <div className="guest-web flex w-full flex-1 flex-col items-center bg-white px-5 pt-10 pb-16 text-[#141414] md:pt-[14vh]" data-guest-app>
      <BrandHeader className="self-stretch md:hidden" />
      {/* THE CONSUMERS PAGE (MESITA-6718, Pato on the left-aligned page with a
          big empty QR box: "this looks like shit"): drawn like the Create page,
          one centred column — a pill, the title, one line; one white card
          holding the QR and both stores; the four value propositions two by
          two; Terms · Privacy. Nothing for places and no Referrals here
          (MESITA-6712). */}
      <div className="flex w-full max-w-[760px] flex-col items-center text-center">
        <span className="mb-6 inline-flex h-9 items-center gap-2 rounded-full bg-[#ffe4ec] px-4 text-sm font-bold text-[#bb0056]">
          <Smartphone className="h-4 w-4" strokeWidth={2.2} aria-hidden />
          {t("guest.apps.pill")}
        </span>
        <h1 className="text-[40px] leading-none font-extrabold tracking-[-0.04em] text-balance md:text-[56px]">
          {t("guest.apps.heroTitle")}
        </h1>
        <p className="mt-5 max-w-[540px] text-lg leading-[1.45] text-pretty text-[#5d5d5d]">{t("guest.apps.heroLine")}</p>
        <section
          className="mt-10 flex w-full items-center gap-6 rounded-[24px] border border-[#e5e5e5] bg-white p-4 text-left shadow-[0_8px_30px_rgba(0,0,0,0.08)] md:p-5"
          data-guest-app-get
        >
          <div className="hidden shrink-0 flex-col items-center gap-2 md:flex" data-guest-app-qr>
            <AppQr size={132} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-muted-foreground hidden px-1 text-[15px] md:block">{t("guest.apps.scan")}</p>
            <StoreBoxes light className="grid gap-2 sm:grid-cols-2" />
          </div>
        </section>
        <section aria-label={t("guest.apps.valuesLabel")} className="mt-16 grid w-full gap-3 text-left sm:grid-cols-2" data-guest-app-values>
          {VALUES.map(({ key, Icon, bg, fg }) => (
            <div key={key} className="flex items-start gap-4 rounded-[16px] bg-[#f6f6f6] p-6">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-[14px]" style={{ background: bg, color: fg }}>
                <Icon className="h-6 w-6" strokeWidth={2} />
              </span>
              <span className="flex flex-col gap-1.5">
                <span className="text-lg font-extrabold tracking-[-0.02em]">{t(`guest.apps.values.${key}.name`)}</span>
                <span className="text-[15px] leading-[1.45] text-[#4a4a4a]">{t(`guest.apps.values.${key}.line`)}</span>
              </span>
            </div>
          ))}
        </section>
        <nav aria-label={t("guest.apps.mesita")} className="mt-10 flex flex-wrap justify-center gap-x-6">
          <Link href="/terms" className={link}>
            {t("guest.apps.terms")}
          </Link>
          <Link href="/privacy" className={link}>
            {t("guest.apps.privacy")}
          </Link>
        </nav>
      </div>
    </div>
  );
}
