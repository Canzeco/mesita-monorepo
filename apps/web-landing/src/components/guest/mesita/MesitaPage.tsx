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
import { PhoneMesitaHeader } from "../BrandHeader";
import { Faq } from "../Faq";
import { THESES, type ThesisId } from "../investors/theses";
import { GREY_BUTTON, PAGE, WRAP } from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { StoreButtons } from "../pitch/StoreButtons";
import { openContact } from "../shell/contact";

// /mesita, THE MESITA PAGE (MESITA-8123; Pato, 2026-12-28: "5 secciones"):
// the hero, For Consumers, For Businesses, For Investors with the two theses,
// and one list of questions. Nothing else. Drawn again cleaner in MESITA-8127
// (Pato: "la blanca", designs/mesita-page/): everything centred, the photo
// from edge to edge, no button to Discover (the bar has it) and one Contact,
// at the end.
//
// While the Business phone app is not in the stores the businesses' link is
// "Open Mesita for Businesses" (never "portal" or "web", MESITA-7384), and
// the page never prints its address (MESITA-7297).

const M = "guest.mesita";
/** An anchor stops under the header. */
const ANCHOR = "scroll-mt-14 lg:scroll-mt-16";
/** Every section's title, one size. */
const TITLE =
  "text-center text-[34px] leading-[38px] font-bold tracking-[-0.03em] lg:text-[40px] lg:leading-[44px]";

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneMesitaHeader />
      <h1
        className={cn(
          WRAP,
          "py-9 text-center text-[34px] leading-[38px] font-bold tracking-[-0.035em] text-balance lg:max-w-[1060px] lg:py-[72px] lg:text-[clamp(48px,4.7vw,60px)] lg:leading-[1.07] lg:tracking-[-0.04em]",
        )}
      >
        {t(`${M}.title`)}
      </h1>
      <div className="relative h-[108vw] max-h-[620px] lg:h-[48vw] lg:max-h-[760px]">
        <Image
          src="/guest/pages/investors-hero.webp"
          alt={t(`${M}.photo`)}
          fill
          priority
          sizes="(min-width: 1024px) 100vw, 170vw"
          className="object-cover object-[38%_50%] lg:object-[50%_55%]"
        />
      </div>
      <div className="grid gap-3 pt-3 lg:grid-cols-2">
        <Side id="consumers" screen="wallet">
          <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
        </Side>
        <Side id="businesses" screen="business">
          {BUSINESS_APP_OPEN ? (
            <StoreButtons
              apple={BUSINESS_APP_STORE_URL}
              play={BUSINESS_PLAY_STORE_URL}
            />
          ) : (
            <a
              href={BUSINESS_URL}
              className="focus-visible:ring-ds-ink rounded-ds-xs flex h-11 items-center font-semibold underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2"
            >
              {t("guest.apps.openPortal")}
            </a>
          )}
        </Side>
      </div>
      <section
        id="investors"
        className={cn(WRAP, ANCHOR, "pt-16 lg:pt-24")}
        data-section="investors"
      >
        <h2 className={TITLE}>{t(`${M}.investors.title`)}</h2>
        <div className="mt-8 grid gap-8 lg:mt-10 lg:grid-cols-2">
          <Thesis id="thesis" />
          <Thesis id="strategy" />
        </div>
      </section>
      <section
        id="questions"
        className={cn(WRAP, ANCHOR, "max-w-[720px] py-16 lg:max-w-[720px] lg:py-24")}
        data-section="questions"
      >
        <h2 className={cn(TITLE, "mb-6 lg:mb-10")}>{t(`${M}.faq.title`)}</h2>
        <Faq />
        <div className="mt-12 flex justify-center lg:mt-14">
          <button
            type="button"
            onClick={() => openContact()}
            className={GREY_BUTTON}
            data-mesita-contact
          >
            {t("place.page.contact")}
          </button>
        </div>
      </section>
    </div>
  );
}

/** One side of Mesita on a grey ground: its name, two short lines, its way
 *  in while there is one, and the top of its app on a phone. */
function Side({
  id,
  screen,
  children,
}: {
  id: "consumers" | "businesses";
  screen: "wallet" | "business";
  /** The store buttons or the link. */
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section
      id={id}
      className={cn(
        ANCHOR,
        "bg-ds-page flex flex-col items-center px-5 pt-12 text-center lg:pt-16",
      )}
      data-section={id}
    >
      <h2 className={TITLE}>{t(`${M}.${id}.title`)}</h2>
      {/* Two sentences, web and app, each on its own line. */}
      <p className="text-ds-muted mt-3 leading-6">
        {t(`${M}.${id}.line`)
          .split(/(?<=\.)\s/)
          .map((sentence) => (
            <span key={sentence} className="block">
              {sentence}{" "}
            </span>
          ))}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-3 empty:hidden">
        {children}
      </div>
      {/* Pushed to the foot, so the two phones stand on one line. */}
      <div className="mt-auto pt-8 lg:pt-10">
        <div className="-mx-2 h-[420px] overflow-hidden px-2 lg:h-[480px]">
          <PhoneFrame
            screen={screen}
            label={t(`${M}.${id}.phone`)}
            className="[--u:6.5px] lg:[--u:8px]"
          />
        </div>
      </div>
    </section>
  );
}

/** One thesis: its photo and its title. All of it opens its page. */
function Thesis({ id }: { id: ThesisId }) {
  const t = useT();
  const { href, photo } = THESES[id];
  return (
    <Link
      href={href}
      className="focus-visible:ring-ds-ink block rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-offset-4"
      data-thesis={id}
    >
      <span className="relative block aspect-[1.5] overflow-hidden rounded-[22px]">
        <Image
          src={photo}
          alt=""
          fill
          sizes="(min-width: 1024px) 580px, 100vw"
          className="object-cover object-[50%_65%]"
        />
      </span>
      <span className="mt-4 block text-[20px] leading-[25px] font-semibold tracking-[-0.01em] text-balance lg:text-[22px] lg:leading-7">
        {t(`guest.apps.investors.${id}.title`)}
      </span>
    </Link>
  );
}
