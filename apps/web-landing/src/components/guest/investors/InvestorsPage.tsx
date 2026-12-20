"use client";

import { Compass, type LucideIcon, Phone, Tag } from "lucide-react";
import { useState } from "react";
import { useT } from "@/i18n/useT";
import { pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS, usd } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { ContactDialog } from "../shell/ContactDialog";

// /investors, MESITA FOR INVESTORS (MESITA-7543, Pato 2026-12-20: "add a
// third section called for investors, but only visible on web"). The wide top
// bar links it after For Businesses; the phone's bottom bar leaves it out
// (nav-items.ts `wideOnly`), though the address opens on any screen.
//
// The app pages' layout (AppListing.tsx, design D) with the photo swapped for
// a dark plum card: how Mesita earns, four figures that are the real prices
// and fees (docs/pricing), never traction or forecasts. On the right the
// slogan, the three guest products as on For Consumers, and Contact, the top
// bar's own form (shell/ContactDialog.tsx). A phone stacks them and scrolls.

// The figures come from the price and fee twins (lib/platform-prices.ts,
// pinned to the server by platform-prices.test.ts), never typed into words.
const EARNS = [
  { key: "fee", figure: pct(MESITA_FEE_BPS.voucher) },
  { key: "bids", figure: pct(MESITA_FEE_BPS.bid) },
  { key: "add", figure: usd("place_create_cents") },
  { key: "premier", figure: usd("premier_pro_cents") },
] as const;

const PRODUCTS: { key: string; Icon: LucideIcon }[] = [
  { key: "find", Icon: Compass },
  { key: "save", Icon: Tag },
  { key: "book", Icon: Phone },
];

export function InvestorsPage() {
  const t = useT();
  const [contact, setContact] = useState(false);
  return (
    <main
      className="guest-web flex min-h-full flex-col bg-white pb-24 text-[#141414] md:grid md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] md:gap-8 md:p-6 md:pb-24 lg:min-h-[calc(100dvh-4rem)] lg:gap-12 lg:p-9 lg:pr-14 xl:gap-16 xl:pr-[72px]"
      data-guest-investors
    >
      <PhoneMesitaHeader className="md:hidden" />

      {/* HOW MESITA EARNS: the photo's place, a dark plum card. */}
      <section className="mx-4 mt-4 flex flex-col justify-center rounded-[26px] bg-[#191116] px-6 py-7 text-white md:m-0 md:rounded-[28px] md:px-10 md:py-10 lg:px-12">
        <p className="text-[13px] font-semibold tracking-[0.08em] text-[#ff9dc0] uppercase md:text-sm">
          {t("guest.apps.investors.earns")}
        </p>
        <ul className="mt-4 flex flex-col md:mt-6">
          {EARNS.map(({ key, figure }, i) => (
            <li
              key={key}
              className={`flex items-baseline gap-4 py-3.5 md:py-5 ${i ? "border-t border-[#3a2a33]" : ""}`}
            >
              <span className="w-[122px] shrink-0 text-[30px] leading-none font-extrabold tracking-[-0.04em] md:w-[190px] md:text-[44px] xl:w-[230px] xl:text-[54px]">
                {figure}
              </span>
              <span className="text-[15px] leading-[1.35] text-[#d4c9cf] md:text-[17px] xl:text-[19px]">
                {t(`guest.apps.investors.${key}.say`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-6 px-5 pt-7 md:justify-center md:gap-7 md:p-0 lg:gap-9">
        <h1 className="text-[34px] leading-[1.02] font-bold tracking-[-0.04em] text-balance text-[#191116] md:text-[44px] lg:text-[56px] xl:text-[64px]">
          {t("guest.apps.investors.line")}
        </h1>

        {/* The three guest products, as For Consumers names them. */}
        <ul className="flex flex-col border-y border-[#e6e3e7]">
          {PRODUCTS.map(({ key, Icon }, i) => (
            <li
              key={key}
              className={`flex items-center gap-4 py-3.5 md:gap-5 md:py-5 ${i ? "border-t border-[#e6e3e7]" : ""}`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-[#ff5c97] text-[#191116] md:size-12 md:rounded-[14px]">
                <Icon aria-hidden className="size-5 md:size-6" strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-baseline lg:gap-5">
                <span className="text-[17px] leading-[1.15] font-bold tracking-[-0.02em] text-[#191116] md:text-[22px] lg:w-[250px] lg:shrink-0 xl:text-[26px]">
                  {t(`guest.apps.listing.${key}.title`)}
                </span>
                <span className="text-[14.5px] leading-[1.4] text-[#3a3238] md:text-[17px] lg:text-[18px]">
                  {t(`guest.apps.listing.${key}.say`)}
                </span>
              </span>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            type="button"
            onClick={() => setContact(true)}
            className="flex h-12 cursor-pointer items-center justify-center rounded-full bg-[#191116] px-7 text-base font-bold whitespace-nowrap text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2 active:scale-[0.98] max-md:w-full md:h-[58px] md:px-9 md:text-lg"
            data-investors-contact
          >
            {t("guest.apps.investors.contact")}
          </button>
          <p className="text-[15px] leading-5 text-[#6b6068] md:text-base">{t("guest.apps.investors.contactLine")}</p>
        </div>
      </div>
      <ContactDialog open={contact} onClose={() => setContact(false)} />
    </main>
  );
}
