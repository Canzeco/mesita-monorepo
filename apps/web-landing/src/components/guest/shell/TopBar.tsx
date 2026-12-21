"use client";

import { useState } from "react";
import Link from "next/link";
import { chooseLanguage, useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { APP_LANGUAGES } from "@/i18n/language";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";
import { useLitTab } from "../use-lit-tab";
import { ContactDialog } from "./ContactDialog";

// THE WIDE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the
// top … when wide, put [it] on the top"; the wine side bar of MESITA-7100 is
// gone). From lg (1024px) up, the design system's WebNav (MESITA-7625,
// assets/design-system/build.py): an `ink` band across the window's top,
// sticky, dark as Pato chose it (MESITA-7442: "try kind dark", "I like D"):
// the white Mesita mark and the word at the left, the phone bar's items
// (nav-items.ts), in its order, as words centred in the band, and at the
// right the languages (EN / ES, a choice kept in a cookie) and the one
// `primary` Contact, which opens the contact form (ContactDialog.tsx,
// MESITA-7445). Links are 15px semibold `on-dark-muted`; the page you are on
// is a `pink-950` capsule with `pink-200` words. 64px tall, not the spec's
// 60: every wide page's height is the window less 4rem (WIDE_PAGE_H).
//
// Below lg the phone header and the bottom bar, never this bar
// (MESITA-7103, Pato 2026-12-15: "if the screen is narrow, bottom menu").
export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const { active } = useGuestLanguage();
  const [contact, setContact] = useState(false);
  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between bg-ds-ink px-6 text-ds-on-dark-muted lg:flex xl:px-8"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className="relative z-10 flex items-center gap-2 rounded-ds-sm py-1 text-[22px] tracking-[-0.03em] text-ds-on-dark outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200"
        data-home-wordmark
      >
        <span aria-hidden className="size-7 bg-white [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="absolute inset-x-0 flex items-center justify-center gap-1 pointer-events-none [&>a]:pointer-events-auto">
        {NAV_ITEMS.map(({ href, labelKey, tab }) => {
          const on = lit === tab;
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-10 items-center rounded-full px-4 text-[15px] leading-5 font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200",
                on ? "bg-ds-pink-950 text-ds-pink-200" : "text-ds-on-dark-muted hover:text-ds-on-dark",
              )}
            >
              {t(labelKey)}
            </Link>
          );
        })}
      </nav>
      <div className="relative z-10 flex items-center gap-4">
        <div className="flex items-center text-[13px] leading-[18px] font-semibold tracking-[0.04em] text-ds-on-dark-muted">
          {APP_LANGUAGES.map((code, i) => (
            <span key={code} className="flex items-center">
              {i > 0 && <span aria-hidden>/</span>}
              <button
                type="button"
                onClick={() => chooseLanguage(code)}
                aria-pressed={active === code}
                className={cn(
                  "flex h-10 cursor-pointer items-center rounded-ds-xs px-1 uppercase outline-none hover:text-ds-on-dark focus-visible:ring-2 focus-visible:ring-ds-pink-200",
                  active === code ? "text-ds-pink-200" : "text-ds-on-dark-muted",
                )}
              >
                {code.slice(0, 2)}
              </button>
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setContact(true)}
          className="flex h-10 cursor-pointer items-center rounded-full bg-ds-tint px-5 text-[15px] leading-5 font-semibold whitespace-nowrap text-ds-on-tint transition outline-none active:opacity-ds-pressed focus-visible:ring-2 focus-visible:ring-ds-pink-200"
          data-top-bar-contact
        >
          {t("place.page.contact")}
        </button>
      </div>
      <ContactDialog open={contact} onClose={() => setContact(false)} />
    </header>
  );
}
