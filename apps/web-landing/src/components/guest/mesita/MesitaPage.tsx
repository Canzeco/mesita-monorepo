"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { PhoneMesitaHeader } from "../BrandHeader";
import { Faq } from "../Faq";
import { THESES, type ThesisId } from "../investors/theses";
import { GREY_BUTTON, PAGE, PINK_BUTTON, WRAP } from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { StoreButtons } from "../pitch/StoreButtons";
import { routeHref } from "../routes";
import { openContact } from "../shell/contact";

// /mesita, THE MESITA PAGE (MESITA-8123; Pato, 2026-12-28: "5 secciones"):
// the hero, Consumers, Businesses, Investors and one list of questions. Drawn
// again in MESITA-8127 (Pato, 2026-12-29: "one section per item, all divided
// equally", designs/mesita-page/): the first four are one height and their
// grounds take turns. Contact is at the end, and only there. The page never
// prints the address of Mesita Business (MESITA-7297).

const M = "guest.mesita";
/** An anchor stops under the header. */
const ANCHOR = "scroll-mt-14 lg:scroll-mt-16";
/** The one height of the hero and the three sections after it. */
const EQUAL = "min-h-[720px]";
/** Every section's title, one size. */
const TITLE =
  "text-center text-[34px] leading-[38px] font-bold tracking-[-0.035em] lg:text-[48px] lg:leading-[52px]";

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneMesitaHeader />
      <header className={cn(EQUAL, "flex flex-col")}>
        <h1
          className={cn(
            WRAP,
            "py-9 text-center text-[34px] leading-[38px] font-bold tracking-[-0.035em] text-balance lg:max-w-[1060px] lg:py-14 lg:text-[clamp(48px,4.7vw,60px)] lg:leading-[1.07] lg:tracking-[-0.04em]",
          )}
        >
          {t(`${M}.title`)}
        </h1>
        <div className="relative min-h-[380px] flex-1">
          <Image
            src="/guest/pages/investors-hero.webp"
            alt={t(`${M}.photo`)}
            fill
            priority
            sizes="(min-width: 1024px) 100vw, 180vw"
            className="object-cover object-[38%_50%] lg:object-[50%_62%]"
          />
        </div>
      </header>
      <App
        id="consumers"
        screen="wallet"
        apple={APP_STORE_URL}
        play={PLAY_STORE_URL}
      />
      <App
        id="businesses"
        screen="business"
        apple={BUSINESS_APP_STORE_URL}
        play={BUSINESS_PLAY_STORE_URL}
      />
      <section
        id="investors"
        className={cn(
          ANCHOR,
          EQUAL,
          "bg-ds-page flex flex-col items-center px-5 pt-12 pb-7 lg:pt-16 lg:pb-10",
        )}
        data-section="investors"
      >
        <h2 className={TITLE}>{t(`${M}.investors.title`)}</h2>
        <p className={LINE}>{t(`${M}.investors.line`)}</p>
        <div className="relative mt-8 flex min-h-[300px] w-full max-w-[880px] flex-1 items-end justify-center overflow-hidden rounded-[22px] pb-6 lg:mt-10">
          <Image
            src={THESES.strategy.photo}
            alt=""
            fill
            sizes="(min-width: 1024px) 880px, 150vw"
            className="object-cover object-[50%_60%]"
          />
          <button
            type="button"
            onClick={() => openContact("investor")}
            className="bg-ds-paper text-ds-ink focus-visible:ring-ds-ink active:opacity-ds-pressed relative h-[50px] cursor-pointer rounded-full px-7 text-[17px] leading-[22px] font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
            data-investors-contact
          >
            {t("guest.apps.investors.raise.send")}
          </button>
        </div>
        <p className="text-ds-muted mt-6 mb-1 text-[15px] leading-5">
          {t(`${M}.investors.read`)}
        </p>
        <ThesisLink id="thesis" />
        <ThesisLink id="strategy" />
      </section>
      <section
        id="questions"
        className={cn(
          WRAP,
          ANCHOR,
          "max-w-[720px] pt-16 pb-12 lg:max-w-[720px] lg:py-24",
        )}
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

/** A section's words under its title; a line break in the words is kept. */
const LINE =
  "text-ds-muted mt-3 text-center text-[20px] leading-[26px] text-balance whitespace-pre-line lg:text-[22px] lg:leading-7";

/** One of the two apps: its name, its lines, the customers' way to Discover on
 *  the web, its two stores and the top of the app on a phone, cut by the section's foot. */
function App({
  id,
  screen,
  apple,
  play,
}: {
  id: "consumers" | "businesses";
  screen: "wallet" | "business";
  apple: string | null;
  play: string | null;
}) {
  const t = useT();
  return (
    <section
      id={id}
      className={cn(
        ANCHOR,
        "flex h-[720px] flex-col items-center overflow-hidden px-5 pt-12 lg:pt-16",
        id === "consumers" ? "bg-ds-page" : "bg-ds-paper",
      )}
      data-section={id}
    >
      <h2 className={TITLE}>{t(`${M}.${id}.title`)}</h2>
      <p className={LINE}>{t(`${M}.${id}.line`)}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {id === "consumers" ? (
          <Link
            href={routeHref("discover")}
            className={cn(
              PINK_BUTTON,
              "h-[50px] w-full max-w-[316px] py-0 lg:w-auto",
            )}
            data-discover-places
          >
            {t(`${M}.discover`)}
          </Link>
        ) : null}
        <StoreButtons apple={apple} play={play} />
      </div>
      <PhoneFrame
        screen={screen}
        label={t(`${M}.${id}.phone`)}
        className="mt-8 [--u:min(7.25px,calc((100vw-56px)/41.4))] lg:mt-10 lg:[--u:8.2px]"
      />
    </section>
  );
}

/** One thesis, as the link that opens it. */
function ThesisLink({ id }: { id: ThesisId }) {
  const t = useT();
  return (
    <Link
      href={THESES[id].href}
      className="focus-visible:ring-ds-ink rounded-ds-sm py-2 text-center text-[16px] leading-[22px] font-semibold text-balance underline decoration-1 underline-offset-4 outline-none focus-visible:ring-2 lg:text-[17px]"
      data-thesis={id}
    >
      {t(`guest.apps.investors.${id}.title`)}
    </Link>
  );
}
