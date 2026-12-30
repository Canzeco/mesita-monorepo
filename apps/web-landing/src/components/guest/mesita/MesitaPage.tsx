"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { BUSINESS_URL } from "@/components/landing/urls";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { PhoneMesitaHeader } from "../BrandHeader";
import { Faq } from "../Faq";
import { THESIS_HREF } from "../investors/theses";
import { BUTTON_ROW, PAGE, ROW_CONTACT, ROW_PINK, WRAP } from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { StoreButtons } from "../pitch/StoreButtons";
import { routeHref } from "../routes";
import { openContact } from "../shell/contact";
import { Computer, WebComputer } from "./Computer";

// /mesita, THE MESITA PAGE (MESITA-8123). Since MESITA-8144 (Pato,
// 2026-12-29, designs/apps-three-products/) it is the hero, three products,
// Investors and one list of questions: Mesita App, Mesita Website and Mesita
// Business Website, each a name, what it does, its buttons and its screens,
// with no line of words. The first five are one height and their grounds take
// turns (MESITA-8127). It ends with the last question: no Contact there
// (MESITA-8128). Business is a web portal, never an app (MESITA-8132), on a
// computer, never a window floating (MESITA-8136).

const M = "guest.mesita";
/** An anchor stops under the header. */
const ANCHOR = "scroll-mt-14 lg:scroll-mt-16";
/** The one height of the hero and the three sections after it. */
const EQUAL = "min-h-[720px]";
/** A product's section: its name, what it does, its buttons, its screens. */
const SECTION = cn(
  ANCHOR,
  "flex h-[720px] flex-col items-center overflow-hidden px-5 pt-12 lg:pt-16",
);
/** Every section's title, one size. */
const TITLE =
  "text-center text-[34px] leading-[38px] font-bold tracking-[-0.035em] lg:text-[64px] lg:leading-[68px] lg:tracking-[-0.04em]";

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
      <section
        id="app"
        className={cn(SECTION, "bg-ds-page")}
        data-section="app"
      >
        <h2 className={TITLE}>{t(`${M}.app.title`)}</h2>
        <Features of="app" chip="bg-ds-paper" />
        <div className={BUTTON_ROW}>
          <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
        </div>
        <PhoneFrame
          screen="wallet"
          label={t(`${M}.app.phone`)}
          className="mt-8 [--u:min(7.73px,calc((100vw-40px)/41.4))] lg:mt-10 lg:[--u:8.2px]"
        />
      </section>
      <section
        id="website"
        className={cn(SECTION, "bg-ds-paper")}
        data-section="website"
      >
        <h2 className={TITLE}>{t(`${M}.website.title`)}</h2>
        <Features of="website" chip="bg-ds-fill" />
        <div className={cn(BUTTON_ROW, "grid-cols-1 lg:max-w-[220px]")}>
          <Link
            href={routeHref("discover")}
            className={ROW_PINK}
            data-open-website
          >
            {t(`${M}.website.open`)}
          </Link>
        </div>
        <Screens
          phone="web"
          phoneLabel={t(`${M}.website.phone`)}
          computer={<WebComputer label={t(`${M}.website.computer`)} />}
        />
      </section>
      <section
        id="business"
        className={cn(SECTION, "bg-ds-page")}
        data-section="business"
      >
        <h2 className={TITLE}>{t(`${M}.business.title`)}</h2>
        <Features of="business" chip="bg-ds-paper" />
        <div className={BUTTON_ROW}>
          <a href={BUSINESS_URL} className={ROW_PINK} data-open-portal>
            {t(`${M}.business.open`)}
          </a>
          <GetInTouch kind="general" />
        </div>
        <Screens
          phone="portal"
          phoneLabel={t(`${M}.business.phone`)}
          computer={<Computer label={t(`${M}.business.computer`)} />}
        />
      </section>
      <section
        id="investors"
        className={cn(
          ANCHOR,
          EQUAL,
          "bg-ds-paper flex flex-col items-center px-5 pt-12 pb-7 lg:pt-16 lg:pb-10",
        )}
        data-section="investors"
      >
        <h2 className={TITLE}>{t(`${M}.investors.title`)}</h2>
        <p className={LINE}>{t(`${M}.investors.line`)}</p>
        <div className={BUTTON_ROW}>
          <Link href={THESIS_HREF} className={ROW_PINK} data-read-thesis>
            {t(`${M}.investors.read`)}
          </Link>
          <GetInTouch kind="investor" />
        </div>
        <div className="relative mt-8 min-h-[300px] w-full max-w-[880px] flex-1 overflow-hidden rounded-[22px] lg:mt-10">
          <Image
            src="/guest/pages/essay-2.webp"
            alt=""
            fill
            sizes="(min-width: 1024px) 880px, 150vw"
            className="object-cover object-[50%_60%]"
          />
        </div>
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
      </section>
    </div>
  );
}

/** A section's words under its title; a line break in the words is kept. */
const LINE =
  "text-ds-muted mt-3 text-center text-[20px] leading-[26px] text-balance whitespace-pre-line lg:mt-2 lg:text-[24px] lg:leading-[30px]";

/** The one way to write to us, the same in Businesses and in Investors: a
 *  place writes to Mesita, an investor gets the investors' form. */
function GetInTouch({ kind }: { kind: "general" | "investor" }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openContact(kind)}
      className={ROW_CONTACT}
      data-get-in-touch={kind}
    >
      {t("guest.apps.investors.raise.send")}
    </button>
  );
}

/** What each product does, in the order Pato typed them (2026-12-29,
 *  MESITA-8144). A product says nothing else: Questions explains. */
const FEATURES = {
  app: ["prepayments"],
  website: ["discovery", "prepayments", "reservations"],
  business: ["discovery", "prepayments", "capital"],
} as const;

function Features({
  of,
  chip,
}: {
  of: keyof typeof FEATURES;
  /** The capsule's ground: the one the section is not. */
  chip: string;
}) {
  const t = useT();
  return (
    <ul className="mt-4 flex flex-wrap justify-center gap-2" data-features={of}>
      {FEATURES[of].map((feature) => (
        <li
          key={feature}
          className={cn(
            "flex h-9 items-center rounded-full px-4 text-[16px] leading-[22px] font-semibold lg:text-[17px]",
            chip,
          )}
        >
          {t(`${M}.features.${feature}`)}
        </li>
      ))}
    </ul>
  );
}

/** A website's two screens (Pato, 2026-12-29: a computer, never a window
 *  floating, and a phone, since a website opens on both): the laptop with a
 *  phone standing in front of its right edge. Whole at every width. */
function Screens({
  computer,
  phone,
  phoneLabel,
}: {
  computer: ReactNode;
  phone: "web" | "portal";
  phoneLabel: string;
}) {
  return (
    <div
      className="relative my-auto flex-none max-md:[zoom:0.48] md:mt-8 md:mb-0"
      data-screens={phone}
    >
      {computer}
      <PhoneFrame
        screen={phone}
        label={phoneLabel}
        className="absolute right-2 bottom-0 [--u:4.4px] md:-right-14"
      />
    </div>
  );
}
