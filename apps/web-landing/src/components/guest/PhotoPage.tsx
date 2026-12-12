"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { AppQr } from "./AppQr";
import { BrandHeader } from "./BrandHeader";

// ONE PHOTO, ONE TITLE, ONE LINE (MESITA-6804, Pato 2026-12-12: "not
// scrollable, super simple … one big image as background for consumers and
// for referrals"): the Consumers (/app) and Referrals pages. The photo fills
// the page; its foot falls to black, and the words and the QR sit there in
// white. The page is the window's height and grows only when a very short
// window cannot hold the words.
//
// From md the QR sits at the right with the note under it. Below md there is
// no QR (the phone is the phone): the note goes under the line, then Terms
// and Privacy, which from md live in the side menu (shell/TopBar).
//
// Until a store address is set (lib/app-stores.ts, MESITA-6620) the note says
// the app is coming; once set, a white button per live store takes its place.

export function PhotoPage({
  photo,
  title,
  line,
  soon,
  bar,
  legal = false,
  embedded = false,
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
  [key: `data-${string}`]: boolean | string;
}) {
  const t = useT();
  const live = LIVE_STORES.length > 0;
  return (
    <div
      className={cn(
        "guest-web flex w-full flex-col",
        embedded
          ? "mt-10 min-h-[560px]"
          : bar
            ? "min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] md:min-h-dvh"
            : // The shell keeps the bar's room on every page; take it back.
              "-mb-[calc(4.5rem+env(safe-area-inset-bottom))] min-h-dvh md:mb-0",
      )}
      {...data}
    >
      {embedded ? null : <BrandHeader className="md:hidden" />}
      <section className="relative isolate flex flex-1 flex-col justify-end overflow-hidden bg-[#141414] text-white">
        <Image src={photo} alt="" fill priority sizes="100vw" className="-z-20 object-cover object-[50%_40%]" />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.86),rgba(0,0,0,0.7)_26%,rgba(0,0,0,0)_62%)]"
        />
        <div className="flex items-end justify-between gap-14 px-5 pt-40 pb-7 md:p-10 lg:p-14">
          <div className="flex min-w-0 flex-col gap-3.5 md:gap-5">
            <h1 className="text-[52px] leading-none font-extrabold tracking-[-0.04em] text-balance lg:text-[72px] xl:text-[80px]">
              {title}
            </h1>
            <p className="max-w-[620px] text-lg leading-[1.4] text-pretty lg:text-[22px]">{line}</p>
            {live ? (
              <div className="mt-1 flex flex-wrap gap-3">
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
              <p className="text-[15px] leading-[1.45] font-bold md:hidden">{soon}</p>
            )}
            {legal ? (
              <nav aria-label={t("guest.apps.mesita")} className="-mb-3 flex gap-5 md:hidden">
                {(["terms", "privacy"] as const).map((page) => (
                  <Link
                    key={page}
                    href={`/${page}`}
                    className="flex min-h-11 items-center rounded text-[13px] text-white/85 outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {t(`guest.apps.${page}`)}
                  </Link>
                ))}
              </nav>
            ) : null}
          </div>
          <div className="hidden w-[184px] shrink-0 flex-col items-center gap-3 md:flex">
            <AppQr size={152} className="rounded-[20px] border-0 p-4" />
            <p className="text-center text-sm leading-5 text-balance">{live ? t("guest.getApp.scan") : soon}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
