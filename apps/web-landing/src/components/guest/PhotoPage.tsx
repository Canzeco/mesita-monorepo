"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { AppQr } from "./AppQr";
import { PhoneMesitaHeader } from "./BrandHeader";

// ONE PHOTO, ONE TITLE, ONE LINE (MESITA-6804, Pato 2026-12-12: "not
// scrollable, super simple … one big image as background for consumers and
// for referrals"): the photo under a link's hand-off or a code, and since
// MESITA-6831 the head of Businesses (Pato: "this must also be full
// background"). The photo fills
// the page; its foot falls to black, and the words and the QR sit there in
// white. The page is the window's height and grows only when a very short
// window cannot hold the words.
//
// From md the QR sits at the right with the note under it. Below md there is
// no QR (the phone is the phone) and the photo is the whole screen
// (MESITA-6808, Pato 2026-12-13: the white header band over a cut photo
// "looks like shit"): the word "Mesita" sits on the photo in white, the note
// is a glass chip under the line, then Terms · Privacy, small and quiet,
// over a hairline. From md those two links live in the top bar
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
  photoPosition = "object-[50%_30%] md:object-[50%_40%]",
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
  /** Where the photo's crop centres (Tailwind object-position classes). */
  photoPosition?: string;
  title: ReactNode;
  /** Optional: /app says one sentence, no line (MESITA-6858). */
  line?: string;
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
          "bg-ds-ink text-ds-on-dark relative isolate flex flex-col justify-end overflow-hidden",
          embedded
            ? "min-h-[560px]"
            : bar
              ? "min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] lg:min-h-[calc(100dvh-4rem)]"
              : "min-h-dvh",
        )}
      >
        <Image
          src={photo}
          alt=""
          fill
          priority
          sizes="100vw"
          className={cn("-z-20 object-cover", photoPosition)}
        />
        {/* The foot falls to black under the words; on a phone the head
            darkens too, so the white word "Mesita" reads on the photo. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.92),rgba(0,0,0,0.78)_24%,rgba(0,0,0,0.25)_52%,rgba(0,0,0,0)_68%)] md:bg-[linear-gradient(to_top,rgba(0,0,0,0.86),rgba(0,0,0,0.7)_26%,rgba(0,0,0,0)_62%)]"
        />
        {/* The phone's Mesita header, as on Discover and Create
            (MESITA-6848): one header on every guest page. */}
        {full ? (
          <PhoneMesitaHeader className="absolute inset-x-0 top-0" />
        ) : null}
        <div className="flex items-end justify-between gap-14 px-5 pt-40 pb-6 md:p-10 lg:p-14">
          <div className="flex min-w-0 flex-col gap-3 md:gap-5">
            <h1 className="text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance md:text-[56px] md:leading-none md:tracking-[-0.04em] lg:text-[56px] xl:text-[56px]">
              {title}
            </h1>
            {line ? (
              <p className="text-ds-on-dark/80 md:text-ds-on-dark max-w-[620px] text-[17px] leading-[1.45] text-pretty md:text-[17px] md:leading-[1.4] lg:text-[22px]">
                {line}
              </p>
            ) : null}
            {live ? (
              <div className="mt-2 flex flex-wrap gap-3 md:mt-1">
                {LIVE_STORES.map((store) => (
                  <a
                    key={store.id}
                    href={store.href}
                    className="bg-ds-paper text-ds-ink focus-visible:ring-ds-paper flex h-12 items-center justify-center rounded-full px-6 text-base font-bold whitespace-nowrap transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    data-store-button
                  >
                    {t(`guest.apps.${store.id}`)}
                  </a>
                ))}
              </div>
            ) : (
              // A phone has no QR: the note is a glass chip under the line.
              // No pulsing "on its way" dot: the app reads as available
              // (MESITA-6828).
              <p
                className="border-ds-paper/20 bg-ds-paper/10 mt-2 inline-flex w-fit max-w-full items-start gap-3 rounded-(--ds-radius-lg) border px-4 py-2 text-[15px] leading-5 font-semibold backdrop-blur-md md:hidden"
                data-soon-chip
              >
                {soon}
              </p>
            )}
            {legal ? (
              <nav
                aria-label={t("guest.apps.mesita")}
                className="border-ds-paper/15 mt-4 -mb-2 flex items-center gap-1 border-t pt-1 md:hidden"
              >
                {(["terms", "privacy"] as const).map((page, i) => (
                  <Fragment key={page}>
                    {i > 0 ? (
                      <span aria-hidden className="text-ds-on-dark/35">
                        ·
                      </span>
                    ) : null}
                    <Link
                      href={`/${page}`}
                      className="text-ds-on-dark/60 hover:text-ds-on-dark focus-visible:ring-ds-paper flex min-h-11 items-center rounded-(--ds-radius-xs) px-1 text-[13px] outline-none first:-ml-1 focus-visible:ring-2"
                    >
                      {t(`guest.apps.${page}`)}
                    </Link>
                  </Fragment>
                ))}
              </nav>
            ) : null}
          </div>
          <div className="hidden w-[184px] shrink-0 flex-col items-center gap-3 md:flex">
            <AppQr
              size={152}
              className="rounded-(--ds-radius-xl) border-0 p-4"
            />
            <p className="text-center text-[15px] leading-5 text-balance">
              {live ? t("guest.getApp.scan") : soon}
            </p>
          </div>
        </div>
      </section>
      {children}
    </div>
  );
}
