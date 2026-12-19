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
// gone). From lg (1024px) up, a dark plum 64px band across the window's top,
// sticky (MESITA-7442, Pato 2026-12-18: "try kind dark", "I like D"; the
// white band of MESITA-7441 is gone): the white Mesita mark and the word at
// the left, the phone bar's items (nav-items.ts), in its order, as words
// centred in the band, and at the right the languages (EN / ES, a choice kept
// in a cookie) and a pink Contact, which opens the contact form
// (ContactDialog.tsx, MESITA-7445). The page you are
// on is pink and semibold on a plum pill; the rest are pale.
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
      className="guest-web sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between border-b border-[#3a2a33] bg-[#191116] px-6 text-[#d4c9cf] lg:flex xl:px-10"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className="relative z-10 flex items-center gap-2 rounded-lg py-1 text-[22px] tracking-[-0.03em] text-white outline-none focus-visible:ring-2 focus-visible:ring-[#ff5c97]"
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
                "flex h-10 items-center rounded-full px-4 text-[15px] whitespace-nowrap transition outline-none hover:bg-[#2a1c24] hover:text-white focus-visible:ring-2 focus-visible:ring-[#ff5c97]",
                on ? "bg-[#3a1f2b] font-semibold text-[#ff9dc0] hover:bg-[#3a1f2b] hover:text-[#ff9dc0]" : "font-medium text-[#d4c9cf]",
              )}
            >
              {t(labelKey)}
            </Link>
          );
        })}
      </nav>
      <div className="relative z-10 flex items-center gap-4">
        <div className="flex items-center text-sm font-semibold tracking-[0.04em] text-[#8f8189]">
          {APP_LANGUAGES.map((code, i) => (
            <span key={code} className="flex items-center">
              {i > 0 && <span aria-hidden>/</span>}
              <button
                type="button"
                onClick={() => chooseLanguage(code)}
                aria-pressed={active === code}
                className={cn(
                  "flex h-10 cursor-pointer items-center rounded-md px-1.5 uppercase outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-[#ff5c97]",
                  active === code ? "text-[#ff9dc0]" : "text-[#d4c9cf]",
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
          className="flex h-10 cursor-pointer items-center rounded-full bg-[#ff5c97] px-5 text-[15px] font-bold whitespace-nowrap text-[#191116] transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white"
          data-top-bar-contact
        >
          {t("place.page.contact")}
        </button>
      </div>
      <ContactDialog open={contact} onClose={() => setContact(false)} />
    </header>
  );
}
