"use client";

import { buttonLook } from "@/components/ui/button";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { BUSINESS_URL } from "@/components/landing/urls";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { PhoneMesitaHeader } from "../BrandHeader";
import { Computer, WebComputer } from "../mesita/Computer";
import {
  Capsule,
  FOOT,
  Footer,
  GetInTouch,
  LINE,
  PinkLink,
  Questions,
  SECTION,
  TITLE,
} from "../mesita/parts";
import { BUTTON_ROW, PAGE } from "../pitch/look";
import { PhoneFrame } from "../pitch/PhoneFrame";
import { StoreButtons } from "../pitch/StoreButtons";
import { routeHref } from "../routes";
import { CapitalPicture } from "./CapitalPicture";

// /products, MESITA PRODUCTS (MESITA-8156; Pato, 2026-12-30: "Mesita App,
// Mesita Guide, Mesita Wallet, Mesita Business, Mesita Capital",
// designs/guide-products-about/). Each product is a name, what it does in a
// word or two, its button and its screen. The App is both halves, the Guide
// only discovery, the Wallet only prepay. The drawing shows famous New York
// places as Partners; the page shows Mesita's own screens instead, since none
// of those places has an agreement with Mesita.

const P = "guest.products";
const PRODUCTS = ["app", "guide", "wallet", "business", "capital"] as const;
type Product = (typeof PRODUCTS)[number];

/** The room between the buttons and a section's picture. */
const PICTURE = "mt-8 flex justify-center lg:mt-13";
/** A phone cut by the section's foot. */
const CUT_PHONE = "h-[479px] overflow-hidden px-1 lg:h-[651px]";
const PHONE = "[--u:7.2px] lg:[--u:9.4px]";
/** Each of the App's two phones, side by side. */
const PAIR = "[--u:3.9px] lg:[--u:9.4px]";
/** The laptop, whole at every width. */
const LAPTOP = "max-md:[zoom:0.46] xl:[zoom:1.3]";
const GREY = "bg-ds-page";

export function ProductsPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-products>
      <PhoneMesitaHeader />
      <header className="flex flex-col items-center px-4 pt-16 pb-14 text-center lg:px-8 lg:pt-30 lg:pb-24">
        <h1 className="text-ds-money-large font-bold text-balance lg:text-ds-display">
          {t(`${P}.title`)}
        </h1>
        <nav
          aria-label={t(`${P}.jump`)}
          className="mt-6 flex flex-wrap justify-center gap-x-5 lg:mt-8 lg:gap-x-11"
        >
          {PRODUCTS.map((id) => (
            <PinkLink key={id} href={`#${id}`}>
              {t(`${P}.${id}.short`)}
            </PinkLink>
          ))}
        </nav>
      </header>
      <ProductSection of="app" className={GREY}>
        {/* In no store yet, and the store addresses are the Wallet's. */}
        <Capsule className="bg-ds-paper mt-6">{t(`${P}.soon`)}</Capsule>
        {/* The Guide's screen and the Wallet's, until the app has its own
            picture: it is both. */}
        <div className={PICTURE} role="img" aria-label={t(`${P}.app.picture`)}>
          <div
            aria-hidden
            className="flex h-[290px] gap-4 overflow-hidden px-1 lg:h-[651px] lg:gap-14"
          >
            <PhoneFrame screen="web" label="" className={PAIR} />
            <PhoneFrame screen="wallet" label="" className={PAIR} />
          </div>
        </div>
      </ProductSection>
      <ProductSection of="guide" className="bg-ds-paper pb-16 md:pb-30">
        <div className={cn(BUTTON_ROW, "grid-cols-1 lg:max-w-[220px]")}>
          <Link
            href={routeHref("discover")}
            className={buttonLook("primary", { full: true })}
            data-open-guide
          >
            {t(`${P}.guide.open`)}
          </Link>
        </div>
        <div className={PICTURE}>
          <WebComputer label={t(`${P}.guide.picture`)} className={LAPTOP} />
        </div>
      </ProductSection>
      <ProductSection of="wallet" className={GREY}>
        {APP_STORE_URL || PLAY_STORE_URL ? (
          <div className={BUTTON_ROW}>
            <StoreButtons apple={APP_STORE_URL} play={PLAY_STORE_URL} />
          </div>
        ) : (
          <Capsule className="bg-ds-paper mt-6">{t(`${P}.soon`)}</Capsule>
        )}
        <div className={PICTURE}>
          <div className={CUT_PHONE}>
            <PhoneFrame
              screen="wallet"
              label={t(`${P}.wallet.picture`)}
              className={PHONE}
            />
          </div>
        </div>
      </ProductSection>
      <ProductSection
        of="business"
        dark
        className={cn(FOOT, "bg-ds-ink text-ds-on-dark")}
      >
        <div className={BUTTON_ROW}>
          <GetInTouch kind="general" className={buttonLook("primary", { full: true, className: "px-1" })} />
          <a href={BUSINESS_URL} className={buttonLook("tintedDark", { full: true, className: "px-1" })} data-open-portal>
            {t(`${P}.business.signIn`)}
          </a>
        </div>
        <div className={cn(PICTURE, "text-ds-ink")}>
          <Computer label={t(`${P}.business.picture`)} className={LAPTOP} />
        </div>
      </ProductSection>
      {/* A purchase, never a loan, and it says it is not available yet
          (docs/vocabulary/products.md). Its name, one line and a picture,
          no steps and no example (Pato, 2026-12-30, MESITA-8164). */}
      <ProductSection of="capital" className={GREY}>
        <Capsule className="bg-ds-paper mt-6">{t(`${P}.notYet`)}</Capsule>
        <div className={cn(PICTURE, "w-full")}>
          <CapitalPicture label={t(`${P}.capital.picture`)} />
        </div>
      </ProductSection>
      <Questions of="products" />
      <Footer />
    </div>
  );
}

function ProductSection({
  of,
  className,
  dark = false,
  children,
}: {
  of: Product;
  className: string;
  dark?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section id={of} className={cn(SECTION, className)} data-section={of}>
      <h2 className={TITLE}>{t(`${P}.${of}.title`)}</h2>
      <p className={cn(LINE, dark && "text-ds-on-dark-muted")}>
        {t(`${P}.${of}.line`)}
      </p>
      {of !== "app" && of !== "capital" ? (
        <p
          className={cn(
            "mt-3 max-w-[560px] text-ds-body text-balance lg:text-ds-body lg:leading-7",
            dark ? "text-ds-on-dark-muted" : "text-ds-muted",
          )}
        >
          {t(`${P}.${of}.how`)}
        </p>
      ) : null}
      {/* Pato's two lines for the Guide (2026-12-30, MESITA-8161). */}
      {of === "guide" ? (
        <p className="text-ds-muted mt-1 max-w-[560px] text-ds-body text-balance lg:text-ds-body lg:leading-7">
          {t(`${P}.guide.who`)}
        </p>
      ) : null}
      {children}
    </section>
  );
}
