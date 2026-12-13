"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { AppQr } from "./AppQr";
import { Wordmark } from "./BrandHeader";
import { HEADER_BAND_HEIGHT } from "./chrome";

// ONE PHOTO, ONE TITLE, ONE LINE (MESITA-6804, Pato 2026-12-12: "not
// scrollable, super simple … one big image as background for consumers and
// for referrals"): the Consumers (/app) and Referrals pages. The photo fills
// the page; its foot falls to black, and the words and the QR sit there in
// white. The page is the window's height and grows only when a very short
// window cannot hold the words.
//
// From md the QR sits at the right with the note under it. Below md there is
// no QR (the phone is the phone) and the photo is the whole screen
// (MESITA-6808, Pato 2026-12-13: the white header band over a cut photo
// "looks like shit"): the word "Mesita" sits on the photo in white, the note
// is a glass chip under the line, then Terms · Privacy, small and quiet,
// over a hairline. From md those two links live in the side menu
// (shell/TopBar).
//
// Until a store address is set (lib/app-stores.ts, MESITA-6620) the note says
// the app is coming; once set, a white button per live store takes its place.
//
// `children` (MESITA-6812, Pato 2026-12-13: "put get the app in the consumer
// page, like the QR, kinda like this but scrollable"): blocks drawn under
// the photo on the same black, so the page scrolls on past the first
// screen. The photo still fills the window; only Consumers passes any.

export function PhotoPage({
  photo,
  title,
  line,
  soon,
  bar,
  legal = false,
  embedded = false,
  children,
  ...data
}: {
  photo: string;
  title: string;
  line: string;
  /** The note while no store is live. */
  soon: string;
  /** Whether the phone's bottom bar is on this page (routes.ts). */
  bar: boolean;
  /** Terms and Privacy under the words on a phone. */
  legal?: boolean;
  /** Under another block (a link's hand-off, a Referrals code): no header and
   *  no full window. */
  embedded?: boolean;
  /** Blocks under the photo; the page scrolls on into them. */
  children?: ReactNode;
  [key: `data-${string}`]: boolean | string;
}) {
  const t = useT();
  const live = LIVE_STORES.length > 0;
  const full = !embedded;
  return (
    <div
      className={cn(
        "guest-web flex w-full flex-col",
        embedded
          ? "mt-10"
          : bar
            ? null
            : // The shell keeps the bar's room on every page; take it back.
              "-mb-[calc(4.5rem+env(safe-area-inset-bottom))] md:mb-0",
      )}
      {...data}
    >
      <section
        className={cn(
          "relative isolate flex flex-col justify-end overflow-hidden bg-[#141414] text-white",
          embedded
            ? "min-h-[560px]"
            : bar
              ? "min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] md:min-h-dvh"
              : "min-h-dvh",
        )}
      >
        <Image
          src={photo}
          alt=""
          fill
          priority
          sizes="100vw"
          className="-z-20 object-cover object-[50%_30%] md:object-[50%_40%]"
        />
        {/* The foot falls to black under the words; on a phone the head
            darkens too, so the white word "Mesita" reads on the photo. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.92),rgba(0,0,0,0.78)_24%,rgba(0,0,0,0.25)_52%,rgba(0,0,0,0)_68%)] md:bg-[linear-gradient(to_top,rgba(0,0,0,0.86),rgba(0,0,0,0.7)_26%,rgba(0,0,0,0)_62%)]"
        />
        {full ? (
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 -z-10 h-32 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.55),rgba(0,0,0,0))] md:hidden"
          />
        ) : null}
        {full ? (
          <header
            className={cn(
              HEADER_BAND_HEIGHT,
              "absolute inset-x-0 top-0 flex items-center px-5 md:hidden",
            )}
          >
            <Wordmark className="text-[28px] text-white" />
          </header>
        ) : null}
        <div className="flex items-end justify-between gap-14 px-5 pt-40 pb-6 md:p-10 lg:p-14">
          <div className="flex min-w-0 flex-col gap-3 md:gap-5">
            <h1 className="text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance md:text-[52px] md:leading-none md:tracking-[-0.04em] lg:text-[72px] xl:text-[80px]">
              {title}
            </h1>
            <p className="max-w-[620px] text-[17px] leading-[1.45] text-pretty text-white/80 md:text-lg md:leading-[1.4] md:text-white lg:text-[22px]">
              {line}
            </p>
            {live ? (
              <div className="mt-2 flex flex-wrap gap-3 md:mt-1">
                {LIVE_STORES.map((store) => (
                  <a
                    key={store.id}
                    href={store.href}
                    className="flex h-12 items-center justify-center rounded-full bg-white px-6 text-base font-bold whitespace-nowrap text-[#141414] transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    data-store-button
                  >
                    {t(`guest.apps.${store.id}`)}
                  </a>
                ))}
              </div>
            ) : (
              // A phone has no QR: the note is a glass chip under the line,
              // a pink dot saying "on its way".
              <p
                className="mt-2 inline-flex w-fit max-w-full items-start gap-2.5 rounded-[18px] border border-white/20 bg-white/10 px-3.5 py-2 text-sm leading-5 font-semibold backdrop-blur-md md:hidden"
                data-soon-chip
              >
                <span
                  aria-hidden
                  className="relative mt-1.5 flex size-2 shrink-0"
                >
                  <span className="absolute inset-0 animate-ping rounded-full bg-[var(--brand-pink-400)] opacity-60 motion-reduce:hidden" />
                  <span className="relative size-2 rounded-full bg-[var(--brand-pink-400)]" />
                </span>
                {soon}
              </p>
            )}
            {legal ? (
              <nav
                aria-label={t("guest.apps.mesita")}
                className="mt-4 -mb-2 flex items-center gap-1 border-t border-white/15 pt-1 md:hidden"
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
            ) : null}
          </div>
          <div className="hidden w-[184px] shrink-0 flex-col items-center gap-3 md:flex">
            <AppQr size={152} className="rounded-[20px] border-0 p-4" />
            <p className="text-center text-sm leading-5 text-balance">
              {live ? t("guest.getApp.scan") : soon}
            </p>
          </div>
        </div>
      </section>
      {children}
    </div>
  );
}
