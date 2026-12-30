"use client";

import { Globe } from "lucide-react";
import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { chooseLanguage, useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { APP_LANGUAGES, type AppLanguage } from "@/i18n/language";
import { useT } from "@/i18n/useT";
import { openContact } from "./contact";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref, type GuestTab } from "../routes";
import { useLitTab } from "../use-lit-tab";

// THE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the top …
// when wide, put [it] on the top"). One `ink` band on every page, the Mesita
// page and its theses included (MESITA-8126, Pato 2026-12-29: "keep the bar
// always black"): the design system's WebNav (MESITA-7625), the items of
// nav-items.ts in the middle, the one you are on in a pill; at the right the
// other language (a choice kept in a cookie) and a pink Contact (Pato,
// 2026-12-30, MESITA-8164: "añádele color", "ponle contacto"). 64px tall, not the spec's 60: every wide page's
// height is the window less 4rem (WIDE_PAGE_H).
//
// From lg only: below it every page draws the phone's header, which holds the
// same items (BrandHeader.tsx, MESITA-8156).

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200";

export function TopBar() {
  const lit = useLitTab();
  return (
    <header
      className="guest-web bg-ds-ink text-ds-on-dark sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between px-6 lg:flex xl:px-8"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className={cn(
          "rounded-ds-sm relative z-10 flex h-10 items-center",
          FOCUS,
        )}
        aria-label="Mesita"
        data-home-wordmark
      >
        <Wordmark className="h-[25px]" />
      </Link>
      {/* Four names (MESITA-8168): in the bar's flow from lg, so they never
          touch the buttons, and centred in the band from xl. */}
      <Pages
        lit={lit}
        className="pointer-events-none flex justify-center xl:absolute xl:inset-x-0 [&>a]:pointer-events-auto"
      />
      <div className="relative z-10 flex items-center gap-2">
        <LanguageSwitch />
        <ContactPill className="h-10 px-5 text-[15px]" />
      </div>
    </header>
  );
}

function Pages({
  lit,
  className,
}: {
  lit: GuestTab | null;
  className: string;
}) {
  const t = useT();
  return (
    <nav
      aria-label={t("guest.nav.label")}
      className={cn("items-center gap-1", className)}
    >
      {NAV_ITEMS.map(({ href, labelKey, tab }) => {
        const on = lit === tab;
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "text-ds-on-dark flex h-10 items-center rounded-full px-4 text-[15px] leading-5 font-semibold tracking-[-0.01em] whitespace-nowrap transition-colors xl:px-[18px]",
              FOCUS,
              on ? "bg-white/15" : "hover:bg-white/10",
            )}
          >
            {t(labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

/** The one pink thing in the wide header. The phone's menu has its own row
 *  for Contact (BrandHeader.tsx). */
function ContactPill({ className }: { className: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openContact("general")}
      className={cn(
        "bg-ds-tint text-ds-on-tint flex shrink-0 cursor-pointer items-center rounded-full font-bold tracking-[-0.01em] whitespace-nowrap transition-opacity hover:opacity-90",
        FOCUS,
        className,
      )}
      data-get-in-touch="general"
    >
      {t("guest.apps.investors.raise.send")}
    </button>
  );
}

const LANGUAGE_NAME: Record<AppLanguage, string> = {
  en: "English",
  "es-MX": "Español",
};

/** The language you are not reading in, by its own name: a tap changes to
 *  it. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { active } = useGuestLanguage();
  return APP_LANGUAGES.filter((code) => code !== active).map((code) => (
    <button
      key={code}
      type="button"
      lang={code}
      onClick={() => chooseLanguage(code)}
      className={cn(
        "text-ds-on-dark flex h-10 cursor-pointer items-center gap-2 rounded-full px-3 text-[15px] font-semibold tracking-[-0.01em] transition-colors hover:bg-white/10",
        FOCUS,
        className,
      )}
    >
      <Globe aria-hidden className="size-[17px]" />
      {LANGUAGE_NAME[code]}
    </button>
  ));
}
