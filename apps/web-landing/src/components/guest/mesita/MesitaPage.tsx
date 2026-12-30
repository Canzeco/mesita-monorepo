"use client";

import { ChevronRight } from "lucide-react";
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
import {
  BUTTON_ROW,
  PAGE,
  ROW_INK,
  ROW_PINK,
  ROW_PLUM,
  WRAP,
} from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { StoreButtons } from "../pitch/StoreButtons";
import { INVESTORS_HREF, routeHref } from "../routes";
import { openContact } from "../shell/contact";
import { Computer, WebComputer } from "./Computer";

// /mesita, ABOUT MESITA (MESITA-8152; Pato, 2026-12-30,
// designs/guide-and-about/): the hero, then Mesita Guide (the web), Mesita
// Wallet (the phone app), Mesita Business (a web portal, never an app),
// Mesita Capital (not available yet) and Investors, each a name, one line and
// its buttons. The questions stay after them. The drawing shows famous New
// York places as Partners; the page shows Mesita's own screens instead, since
// none of those places has an agreement with Mesita.

const M = "guest.mesita";
/** An anchor stops under the header. */
const ANCHOR = "scroll-mt-14 lg:scroll-mt-16";
const SECTION = cn(
  ANCHOR,
  "flex flex-col items-center overflow-hidden px-4 pt-16 text-center lg:px-8 lg:pt-[120px]",
);
/** A section that ends under its words, not under a screen. */
const FOOT = "pb-16 lg:pb-[120px]";
/** Every section's title, one size. */
const TITLE =
  "text-[44px] leading-[46px] font-bold tracking-[-0.045em] text-balance lg:text-[80px] lg:leading-[84px]";
const LINE =
  "mt-4 max-w-[640px] text-[20px] leading-[27px] tracking-[-0.01em] text-balance lg:mt-5 lg:text-[28px] lg:leading-9";
/** The room between the buttons and a section's picture. */
const PICTURE = "mt-7 flex justify-center lg:mt-[52px]";
/** A phone cut by the section's foot. */
const CUT_PHONE = "h-[479px] overflow-hidden px-1 lg:h-[651px]";
const PHONE = "[--u:7.2px] lg:[--u:9.4px]";
/** The laptop, whole at every width. */
const LAPTOP = "max-md:[zoom:0.46] xl:[zoom:1.3]";

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneMesitaHeader>
        <Link
          href={INVESTORS_HREF}
          className="text-ds-on-dark focus-visible:ring-ds-pink-200 rounded-ds-sm flex h-11 items-center px-1 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2"
          data-investors-link
        >
          {t("guest.nav.investors")}
        </Link>
      </PhoneMesitaHeader>
      <header className="flex flex-col items-center px-4 py-16 text-center lg:px-8 lg:py-[120px]">
        <h1 className="max-w-[1060px] text-[38px] leading-10 font-bold tracking-[-0.045em] text-balance lg:text-[72px] lg:leading-[76px]">
          {t(`${M}.title`)}
        </h1>
        <nav
          aria-label={t(`${M}.jump.label`)}
          className="mt-6 flex flex-wrap justify-center gap-x-6 lg:mt-7 lg:gap-x-11"
        >
          {(["guide", "wallet", "business"] as const).map((id) => (
            <a
              key={id}
              href={`#${id}`}
              className="text-ds-tint-text focus-visible:ring-ds-ink rounded-ds-sm inline-flex min-h-11 items-center gap-1 text-[19px] outline-none hover:underline focus-visible:ring-2"
            >
              {t(`${M}.jump.${id}`)}
              <ChevronRight
                aria-hidden
                className="size-[17px]"
                strokeWidth={2.5}
              />
            </a>
          ))}
        </nav>
      </header>
      <section
        id="guide"
        className={cn(SECTION, "bg-[#f5f5f5]")}
        data-section="guide"
      >
        <Words of="guide" />
        <div className={cn(BUTTON_ROW, "grid-cols-1 lg:max-w-[220px]")}>
          <Link
            href={routeHref("discover")}
            className={ROW_INK}
            data-open-guide
          >
            {t(`${M}.guide.open`)}
          </Link>
        </div>
        <div className={cn(PICTURE, "max-md:hidden")}>
          <WebComputer label={t(`${M}.guide.computer`)} className={LAPTOP} />
        </div>
        <div className={cn(PICTURE, "md:hidden")}>
          <div className={CUT_PHONE}>
            <PhoneFrame
              screen="web"
              label={t(`${M}.guide.phone`)}
              className={PHONE}
            />
          </div>
        </div>
      </section>
      <section
        id="wallet"
        className={cn(SECTION, "bg-ds-paper")}
        data-section="wallet"
      >
        <Words of="wallet" />
        <div className={BUTTON_ROW}>
          <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
        </div>
        <div className={PICTURE}>
          <div className={CUT_PHONE}>
            <PhoneFrame
              screen="wallet"
              label={t(`${M}.wallet.phone`)}
              className={PHONE}
            />
          </div>
        </div>
      </section>
      <section
        id="business"
        className={cn(SECTION, FOOT, "bg-ds-ink text-ds-on-dark")}
        data-section="business"
      >
        <Words of="business" line="text-white/[0.78]" />
        <div className={BUTTON_ROW}>
          <GetInTouch kind="general" className={ROW_PINK} />
          <a href={BUSINESS_URL} className={ROW_PLUM} data-open-portal>
            {t(`${M}.business.signIn`)}
          </a>
        </div>
        <div className={cn(PICTURE, "text-ds-ink")}>
          <Computer label={t(`${M}.business.computer`)} className={LAPTOP} />
        </div>
      </section>
      <Capital />
      <section
        id="investors"
        className={cn(SECTION, FOOT, "bg-[#f5f5f5]")}
        data-section="investors"
      >
        <Words of="investors" />
        <div className={BUTTON_ROW}>
          <Link href={THESIS_HREF} className={ROW_PINK} data-read-thesis>
            {t(`${M}.investors.read`)}
          </Link>
          <GetInTouch kind="investor" className={ROW_INK} />
        </div>
        <div className="relative mt-7 aspect-[4/3] w-full max-w-[1120px] overflow-hidden rounded-[24px] lg:mt-[52px] lg:aspect-[2/1] lg:rounded-[32px]">
          <Image
            src="/guest/pages/investors-hero.webp"
            alt={t(`${M}.photo`)}
            fill
            sizes="(min-width: 1152px) 1120px, 150vw"
            className="object-cover object-[50%_62%]"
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
        <h2 className={cn(TITLE, "mb-6 text-center lg:mb-10")}>
          {t(`${M}.faq.title`)}
        </h2>
        <Faq />
      </section>
      <footer className="border-ds-separator text-ds-muted mx-4 flex flex-wrap justify-center gap-x-7 border-t py-2 text-[13px]">
        {(
          [
            ["investors", INVESTORS_HREF],
            ["pricing", "/pricing"],
            ["terms", "/terms"],
            ["privacy", "/privacy"],
          ] as const
        ).map(([key, href]) => (
          <Link
            key={key}
            href={href}
            className="hover:text-ds-ink focus-visible:ring-ds-ink rounded-ds-sm flex min-h-11 items-center outline-none focus-visible:ring-2"
          >
            {t(`${M}.footer.${key}`)}
          </Link>
        ))}
      </footer>
    </div>
  );
}

/** A section's name and its one line. */
function Words({
  of,
  line,
}: {
  of: "guide" | "wallet" | "business" | "investors";
  line?: string;
}) {
  const t = useT();
  return (
    <>
      <h2 className={TITLE}>{t(`${M}.${of}.title`)}</h2>
      <p className={cn(LINE, line)}>{t(`${M}.${of}.line`)}</p>
    </>
  );
}

/** The one way to write to us: a place writes to Mesita, an investor gets
 *  the investors' form. */
function GetInTouch({
  kind,
  className,
}: {
  kind: "general" | "investor";
  className: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openContact(kind)}
      className={className}
      data-get-in-touch={kind}
    >
      {t("guest.apps.investors.raise.send")}
    </button>
  );
}

/** Mesita Capital: what it is in three steps and one example. It is a
 *  purchase, never a loan, and it says it is not available yet
 *  (docs/vocabulary/products.md). */
function Capital() {
  const t = useT();
  const C = `${M}.capital`;
  return (
    <section
      id="capital"
      className={cn(SECTION, FOOT, "bg-ds-paper")}
      data-section="capital"
    >
      <span className="bg-ds-fill mb-4 flex h-8 items-center rounded-full px-3.5 text-[13px] leading-[18px] font-semibold lg:mb-5">
        {t(`${C}.soon`)}
      </span>
      <h2 className={TITLE}>{t(`${C}.title`)}</h2>
      <p className={cn(LINE, "text-ds-muted")}>{t(`${C}.line`)}</p>
      <ol className="mt-12 grid w-full max-w-[1040px] gap-x-8 gap-y-10 lg:mt-[72px] lg:grid-cols-3">
        {(["pays", "serve", "brings"] as const).map((step, i) => (
          <li key={step} className="flex flex-col items-center gap-2">
            <span aria-hidden className={STEP}>
              {i + 1}
            </span>
            <h3 className={SMALL_TITLE}>{t(`${C}.${step}.title`)}</h3>
            <p className="text-ds-muted max-w-[300px] text-[17px] leading-6 text-balance">
              {t(`${C}.${step}.line`)}
            </p>
          </li>
        ))}
      </ol>
      <p className={cn(STEP, "mt-14 lg:mt-[72px]")}>{t(`${C}.example`)}</p>
      <div className="mt-5 grid w-full max-w-[860px] gap-x-8 gap-y-10 lg:grid-cols-2">
        <Amount
          title={t(`${C}.exampleGet.title`)}
          amount="US$5,000"
          when={t(`${C}.exampleGet.when`)}
        />
        <Amount
          title={t(`${C}.exampleServe.title`)}
          amount="US$10,000"
          when={t(`${C}.exampleServe.when`)}
        />
      </div>
      <p className="text-ds-muted mt-10 max-w-[640px] text-[17px] leading-6 text-balance">
        {t(`${C}.close`)}
      </p>
    </section>
  );
}

const STEP = "text-ds-tint-text text-[15px] leading-5 font-semibold";
const SMALL_TITLE =
  "text-[24px] leading-[30px] font-bold tracking-[-0.03em] text-balance lg:text-[28px] lg:leading-[34px]";

function Amount({
  title,
  amount,
  when,
}: {
  title: ReactNode;
  amount: string;
  when: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      <h3 className={SMALL_TITLE}>{title}</h3>
      <p className="mt-2 text-[56px] leading-none font-bold tracking-[-0.05em] lg:text-[80px]">
        {amount}
      </p>
      <p className="text-ds-muted text-[15px] leading-5">{when}</p>
    </div>
  );
}
