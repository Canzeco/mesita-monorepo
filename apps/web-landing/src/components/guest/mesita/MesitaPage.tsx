"use client";

import { buttonLook } from "@/components/ui/button";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { PhoneMesitaHeader } from "../BrandHeader";
import { THESIS_HREF } from "../investors/theses";
import { BUTTON_ROW, PAGE } from "../pitch/look";
import {
  FOOT,
  Footer,
  GetInTouch,
  LINE,
  Questions,
  SECTION,
  TITLE,
} from "./parts";

// /mesita, ABOUT (MESITA-8156; Pato, 2026-12-30,
// MESITA-8164): what Mesita is, in one sentence; then two sections, Read our
// thesis and For Investors; the questions. The products are /products.

const M = "guest.mesita";

export function MesitaPage() {
  const t = useT();
  return (
    <div className={PAGE} data-guest-mesita>
      <PhoneMesitaHeader />
      <header className="flex flex-col items-center px-4 py-16 text-center lg:px-8 lg:py-[120px]">
        <h1 className="max-w-[1060px] text-ds-large-title font-bold text-balance lg:text-ds-display">
          {t(`${M}.title`)}
        </h1>
      </header>
      <section
        id="thesis"
        className={cn(SECTION, FOOT, "bg-[#f5f5f5]")}
        data-section="thesis"
      >
        <h2 className={TITLE}>{t(`${M}.thesis.title`)}</h2>
        <p className={LINE}>{t(`${M}.thesis.line`)}</p>
        <div className={cn(BUTTON_ROW, "grid-cols-1 lg:max-w-[220px]")}>
          <Link href={THESIS_HREF} className={buttonLook("primary", { full: true })} data-read-thesis>
            {t(`${M}.thesis.read`)}
          </Link>
        </div>
      </section>
      <section
        id="investors"
        className={cn(SECTION, FOOT, "bg-ds-paper")}
        data-section="investors"
      >
        <h2 className={TITLE}>{t(`${M}.investors.title`)}</h2>
        <p className={LINE}>{t(`${M}.investors.line`)}</p>
        <div className={cn(BUTTON_ROW, "grid-cols-1 lg:max-w-[220px]")}>
          <GetInTouch kind="investor" className={buttonLook("tinted", { full: true })} />
        </div>
      </section>
      <Questions of="about" />
      <Footer />
    </div>
  );
}
