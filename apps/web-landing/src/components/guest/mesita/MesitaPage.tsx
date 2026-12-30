"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { PhoneMesitaHeader } from "../BrandHeader";
import { THESIS_HREF } from "../investors/theses";
import { BUTTON_ROW, PAGE, ROW_INK, ROW_PINK, WRAP } from "../pitch/look";
import { routeHref } from "../routes";
import {
  ANCHOR,
  Capsule,
  Footer,
  GetInTouch,
  LINE,
  PinkLink,
  Questions,
  SECTION,
  TITLE,
} from "./parts";

// /mesita, ABOUT (MESITA-8156; Pato, 2026-12-30,
// designs/guide-products-about/): what Mesita is, in one sentence; the
// thesis's four parts, each with the product it became; Investors; the
// questions. The products themselves are /products.

const M = "guest.mesita";

/** The thesis's four parts, in its order, and the product each leads to.
 *  `old` keeps the anchor that product had here until MESITA-8156. */
const ACTS = [
  { id: "prepay", product: "wallet", old: "wallet" },
  { id: "discovery", product: "guide", old: "guide" },
  { id: "together", product: "app", old: "mesita" },
  { id: "capital", product: "capital", old: "capital" },
] as const;

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneMesitaHeader />
      <header className="flex flex-col items-center px-4 py-16 text-center lg:px-8 lg:py-[120px]">
        <h1 className="max-w-[1060px] text-[38px] leading-10 font-bold tracking-[-0.045em] text-balance lg:text-[72px] lg:leading-[76px]">
          {t(`${M}.title`)}
        </h1>
      </header>
      <section
        aria-label={t(`${M}.acts.label`)}
        className="bg-[#f5f5f5] py-9 lg:py-[76px]"
        data-section="acts"
      >
        <ul role="list" className={cn(WRAP, "max-w-[1120px]")}>
          {ACTS.map(({ id, product, old }) => (
            <li
              key={id}
              id={old}
              className={cn(
                ANCHOR,
                "border-ds-separator grid gap-2 border-t py-7 first:border-t-0 lg:grid-cols-[300px_1fr_auto] lg:items-baseline lg:gap-8 lg:py-11",
              )}
            >
              <h2 className="text-[32px] leading-[1.1] font-bold tracking-[-0.04em] lg:text-[44px]">
                {t(`${M}.acts.${id}.title`)}
              </h2>
              <p className="text-[20px] leading-[1.3] tracking-[-0.01em] text-balance lg:text-[28px]">
                {t(`${M}.acts.${id}.line`)}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <PinkLink href={`${routeHref("products")}#${product}`} onGrey>
                  {t(`guest.products.${product}.title`)}
                </PinkLink>
                {/* Wherever Capital shows, it says it cannot be had yet
                    (docs/vocabulary/products.md). */}
                {product === "capital" ? (
                  <Capsule>{t("guest.products.notYet")}</Capsule>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section
        id="investors"
        className={cn(SECTION, "bg-ds-paper")}
        data-section="investors"
      >
        <h2 className={TITLE}>{t(`${M}.investors.title`)}</h2>
        <p className={LINE}>{t(`${M}.investors.line`)}</p>
        <div className={BUTTON_ROW}>
          <Link href={THESIS_HREF} className={ROW_PINK} data-read-thesis>
            {t(`${M}.investors.read`)}
          </Link>
          <GetInTouch kind="investor" className={ROW_INK} />
        </div>
      </section>
      <Questions of="about" />
      <Footer />
    </div>
  );
}
