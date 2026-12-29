"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BUSINESS_URL } from "@/components/landing/urls";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { BUSINESS_APP_OPEN } from "@/lib/business-app-open";
import { cn } from "@/lib/utils";
import { Faq } from "../Faq";
import { THESES, thesisFacts, type ThesisId } from "../investors/theses";
import {
  GREY_BUTTON,
  H2,
  PAGE,
  PICTURE,
  PICTURE_SIZES,
  PINK_BUTTON,
  SMALL,
  WRAP,
} from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { PhoneHeader } from "../pitch/PhoneHeader";
import { StoreButtons } from "../pitch/StoreButtons";
import { routeHref } from "../routes";
import { openContact } from "../shell/contact";

// /mesita, THE MESITA PAGE (MESITA-8123; Pato, 2026-12-28: "5 secciones"):
// the hero, For Consumers, For Businesses, For Investors with the two theses,
// and one list of questions. Nothing else.
//
// While the Business phone app is not in the stores the businesses' button is
// "Open Mesita for Businesses" (never "portal" or "web", MESITA-7384), and
// the page never prints its address (MESITA-7297).

const M = "guest.mesita";
/** The room over and under a section; its anchor stops under the header. */
const SECTION = "scroll-mt-14 py-14 lg:scroll-mt-16 lg:py-24";

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneHeader />
      <header className={cn(WRAP, "pt-8 pb-14 lg:pt-16 lg:pb-24")}>
        <h1 className="text-[clamp(38px,4.9vw,70px)] leading-[1.04] font-bold tracking-[-0.04em] text-balance">
          {t(`${M}.title`)}
        </h1>
        <Link
          href={routeHref("discover")}
          className={cn(PINK_BUTTON, "mt-6 mb-9 lg:mt-9 lg:mb-16")}
        >
          {t(`${M}.discover`)}
        </Link>
        <div className={PICTURE}>
          <Image
            src="/guest/pages/investors-hero.webp"
            alt={t(`${M}.photo`)}
            fill
            priority
            sizes={PICTURE_SIZES}
            className="object-cover object-[55%_50%] lg:object-center"
          />
        </div>
      </header>
      <Side id="consumers" screen="wallet">
        <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
      </Side>
      <Side id="businesses" screen="business" phoneFirst>
        {BUSINESS_APP_OPEN ? (
          <StoreButtons
            apple={BUSINESS_APP_STORE_URL}
            play={BUSINESS_PLAY_STORE_URL}
          />
        ) : (
          <a href={BUSINESS_URL} className={GREY_BUTTON}>
            {t("guest.apps.openPortal")}
          </a>
        )}
      </Side>
      <section
        id="investors"
        className={cn(WRAP, SECTION)}
        data-section="investors"
      >
        <div className="mb-9 flex flex-wrap items-center justify-between gap-5 lg:mb-14">
          <h2 className={H2}>{t(`${M}.investors.title`)}</h2>
          <button
            type="button"
            onClick={() => openContact("investor")}
            className={GREY_BUTTON}
            data-investors-contact
          >
            {t(`${M}.investors.contact`)}
          </button>
        </div>
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-10">
          <Thesis id="thesis" />
          <Thesis id="strategy" />
        </div>
      </section>
      <section
        id="questions"
        className={cn(WRAP, SECTION, "max-w-[840px]")}
        data-section="questions"
      >
        <h2 className={cn(H2, "mb-9 text-center lg:mb-14")}>
          {t(`${M}.faq.title`)}
        </h2>
        <Faq />
      </section>
    </div>
  );
}

/** One side of Mesita: its name, one line, its buttons, and its app on a
 *  phone; side by side from lg, stacked and centred under it. */
function Side({
  id,
  screen,
  phoneFirst = false,
  children,
}: {
  id: "consumers" | "businesses";
  screen: "wallet" | "business";
  phoneFirst?: boolean;
  /** The buttons. */
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section
      id={id}
      className={cn(
        WRAP,
        SECTION,
        "flex flex-col items-center gap-10 text-center lg:grid lg:grid-cols-2 lg:gap-16 lg:text-left",
      )}
      data-section={id}
    >
      <div className="min-w-0">
        <h2 className="text-ds-muted text-[19px] leading-7 font-semibold lg:text-[21px] lg:leading-8">
          {t(`${M}.${id}.title`)}
        </h2>
        {/* Two sentences, web and app, each on its own line. */}
        <p className={cn(H2, "mt-3 lg:mt-4")}>
          {t(`${M}.${id}.line`)
            .split(/(?<=\.)\s/)
            .map((sentence) => (
              <span key={sentence} className="block">
                {sentence}{" "}
              </span>
            ))}
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3 empty:hidden lg:mt-9 lg:justify-start">
          {children}
        </div>
      </div>
      <PhoneFrame
        screen={screen}
        label={t(`${M}.${id}.phone`)}
        className={cn(
          "[--u:min(7.6px,calc((100vw-46px)/41.4))] lg:justify-self-center lg:[--u:8.4px]",
          phoneFirst && "lg:-order-1",
        )}
      />
    </section>
  );
}

/** One thesis: its photo, its title, its opening. All of it opens its page. */
function Thesis({ id }: { id: ThesisId }) {
  const t = useT();
  const { href, photo } = THESES[id];
  const { order, time } = thesisFacts(t, id);
  return (
    <Link
      href={href}
      className="focus-visible:ring-ds-ink group block rounded-[28px] outline-none focus-visible:ring-2 focus-visible:ring-offset-4"
      data-thesis={id}
    >
      <span className="relative block aspect-[1.5] overflow-hidden rounded-[28px]">
        <Image
          src={photo}
          alt=""
          fill
          sizes="(min-width: 1024px) 580px, 100vw"
          className="object-cover object-[50%_65%]"
        />
      </span>
      <span className={cn(SMALL, "mt-6 block")}>
        {order} · {time}
      </span>
      <span className="mt-2 block text-[26px] leading-8 font-bold tracking-[-0.028em] text-balance lg:text-[30px] lg:leading-9">
        {t(`guest.apps.investors.${id}.title`)}
      </span>
      <span className="text-ds-muted mt-3 block text-pretty">
        {t(`guest.apps.investors.${id}.lede`)}
      </span>
      <span className="mt-4 block font-semibold underline underline-offset-4 group-hover:no-underline">
        {t(`${M}.investors.read`)}
      </span>
    </Link>
  );
}
