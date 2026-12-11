"use client";

import Link from "next/link";
import { Bell, ChevronRight, SquarePlus, Smartphone, Store } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { BUSINESS_URL, SERVICE_URL } from "@/components/landing/urls";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { BrandHeader } from "./BrandHeader";
import { openAddPlace } from "./add/open-add-place";
import { AppQr } from "./AppQr";
import { routeHref } from "./routes";

// /app, EVERY MESITA APP (MESITA-6485, Pato 2026-12-09: "in the app page you
// mention all the links for the app both consumer and for businesses"): the
// menu's App tab and the one address the QR points at. Redrawn in
// MESITA-6659 (Pato on the grey list of rows: "this looks like shit"):
//
//   PLUM BAND     The Mesita apps · Mesita for iPhone · Mesita for Android
//   FOR PLACES    Mesita Business (ink tile) · Add your place (pink tile,
//                 opens the Add a place modal, MESITA-6664)
//                 Mesita Service (one grey row)
//   LINKS         For business · Terms · Privacy
//
// Until a store address is set (lib/app-stores.ts, MESITA-6620; Pato sets
// it on launch day, MESITA-6443) a store box wears a white Soon pill and
// links nothing. Set, the box links its store and its line names it in plain
// text ("Download on the App Store", "Get it on Google Play"); the official
// badge files come on launch day. From md the QR sits beside the places, for
// a phone to scan.

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

/** One store on the plum band: a white hairline box, a white Soon pill
 *  until the store is live. */
function StoreBox({ name, line, href, soon }: { name: string; line: string; href?: string; soon: string }) {
  const className =
    "flex min-h-16 items-center gap-3 rounded-[18px] border border-white/30 bg-white/10 px-3.5 py-2.5 text-white";
  const inner: ReactNode = (
    <>
      <Smartphone className="h-[22px] w-[22px] shrink-0" strokeWidth={2} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{name}</span>
        <span className="text-[13px] text-white/85">{line}</span>
      </span>
      {href ? (
        <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden />
      ) : (
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[var(--brand-pink-950)]">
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
export function StoreBoxes({ className }: { className?: string }) {
  const t = useT();
  const soon = t("guest.apps.soon");
  return (
    <div className={className}>
      <StoreBox
        name={t("guest.apps.iphone")}
        line={t(APP_STORE_URL ? "guest.apps.appStore" : "guest.apps.appStoreLine")}
        href={APP_STORE_URL || undefined}
        soon={soon}
      />
      <StoreBox
        name={t("guest.apps.android")}
        line={t(PLAY_STORE_URL ? "guest.apps.playStore" : "guest.apps.playStoreLine")}
        href={PLAY_STORE_URL || undefined}
        soon={soon}
      />
    </div>
  );
}

/** A door for a place, Home's banner tile (HomeBanner): 22px corners, the
 *  white round icon at the foot. */
function Tile(props: {
  className: string;
  eyebrow: string;
  title: string;
  line: string;
  icon: ReactNode;
  href: string;
  /** A plain click opens this instead of following the link. */
  onOpen?: () => void;
}) {
  const { onOpen } = props;
  return (
    <a
      href={props.href}
      onClick={
        onOpen
          ? (e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              onOpen();
            }
          : undefined
      }
      className={`${FOCUS} focus-visible:ring-primary flex min-h-42 min-w-0 flex-col justify-between gap-3 rounded-[22px] p-4 text-white transition active:scale-[0.97] ${props.className}`}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-[13px] font-semibold text-white/85">{props.eyebrow}</span>
        <span className="text-[22px] leading-[1.15] font-extrabold tracking-[-0.02em]">{props.title}</span>
        <span className="text-sm leading-[1.35] text-white/90">{props.line}</span>
      </span>
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center self-end rounded-full bg-white text-[#141414]"
      >
        {props.icon}
      </span>
    </a>
  );
}

export function AppDownload() {
  const t = useT();
  const link =
    "text-foreground focus-visible:ring-primary flex min-h-11 items-center rounded text-[15px] font-semibold underline underline-offset-[3px] outline-none focus-visible:ring-2";
  return (
    <div className="guest-web bg-card flex flex-1 flex-col" data-guest-app>
      <BrandHeader className="md:hidden" />
      <section className="bg-[var(--brand-pink-950)] text-white" data-guest-app-band>
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-7 pb-6 md:px-6 md:pt-12 md:pb-10">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-[32px] leading-[1.15] font-extrabold tracking-[-0.02em]">{t("guest.apps.title")}</h1>
            <p className="text-base leading-[1.4] text-white/85">{t("guest.apps.iphoneLine")}</p>
          </div>
          <StoreBoxes className="grid gap-2 md:grid-cols-2 md:gap-3" />
        </div>
      </section>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pt-6 pb-7 md:flex-row md:items-start md:gap-10 md:px-6 md:py-10">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-extrabold tracking-[-0.02em]">{t("guest.apps.places")}</h2>
            <div className="grid grid-cols-2 gap-2">
              <Tile
                className="bg-[#141414]"
                eyebrow={t("guest.apps.owners")}
                title={t("guest.apps.business")}
                line={t("guest.apps.businessLine")}
                icon={<Store className="h-[18px] w-[18px]" strokeWidth={2} />}
                href={BUSINESS_URL}
              />
              <Tile
                className="bg-[var(--brand-pink-600)]"
                eyebrow={t("guest.apps.newHere")}
                title={t("guest.apps.addPlace")}
                line={t("guest.apps.addPlaceLine")}
                icon={<SquarePlus className="h-[18px] w-[18px]" strokeWidth={2} />}
                href={BUSINESS_URL}
                onOpen={() => openAddPlace()}
              />
            </div>
            <a
              href={SERVICE_URL}
              className={`${FOCUS} focus-visible:ring-primary bg-fill flex min-h-19 items-center gap-3 rounded-[18px] p-3.5 transition hover:brightness-95`}
            >
              <span
                aria-hidden
                className="bg-card flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <Bell className="h-5 w-5" strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-base font-bold">{t("guest.apps.service")}</span>
                <span className="text-muted-foreground text-sm leading-[1.35]">{t("guest.apps.serviceLine")}</span>
              </span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden />
            </a>
          </section>
          <nav aria-label={t("guest.apps.mesita")} className="border-border flex flex-wrap gap-x-6 border-t pt-1">
            <Link href={routeHref("business")} className={link}>
              {t("guest.apps.about")}
            </Link>
            <Link href="/terms" className={link}>
              {t("guest.apps.terms")}
            </Link>
            <Link href="/privacy" className={link}>
              {t("guest.apps.privacy")}
            </Link>
          </nav>
        </div>
        <aside className="border-border bg-card hidden w-64 shrink-0 flex-col items-center gap-3 rounded-2xl border p-5 text-center md:flex">
          <AppQr />
          <p className="text-muted-foreground text-sm">{t("guest.apps.scan")}</p>
        </aside>
      </div>
    </div>
  );
}
