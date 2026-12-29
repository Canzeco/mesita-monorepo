"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { chooseLanguage, useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { APP_LANGUAGES } from "@/i18n/language";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref, type GuestTab } from "../routes";
import { useLitTab } from "../use-lit-tab";
import { openContact } from "./contact";

// THE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the top …
// when wide, put [it] on the top"). One `ink` band on every page, the Mesita
// page and its theses included (MESITA-8126, Pato 2026-12-29: "keep the bar
// always black"): the design system's WebNav (MESITA-7625), the items of
// nav-items.ts, the languages (EN / ES, a choice kept in a cookie) and
// Contact (contact.ts). 64px tall, not the spec's 60: every wide page's
// height is the window less 4rem (WIDE_PAGE_H).
//
// From lg only: below it every page draws its own phone header (MESITA-7103,
// Pato 2026-12-15: "if the screen is narrow, bottom menu").

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200";

export function TopBar() {
  const lit = useLitTab();
  const t = useT();
  // The Mesita page ends in its own Contact, the only one on it (MESITA-8127).
  const contact = usePathname() !== routeHref("mesita");
  return (
    <header
      className="guest-web bg-ds-ink text-ds-on-dark-muted sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between px-6 lg:flex xl:px-8"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className={cn(
          "rounded-ds-sm text-ds-on-dark relative z-10 flex items-center gap-2 py-1 text-[22px] tracking-[-0.03em]",
          FOCUS,
        )}
        data-home-wordmark
      >
        <span
          aria-hidden
          className="size-7 bg-white [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]"
        />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <Pages
        lit={lit}
        className="pointer-events-none absolute inset-x-0 flex justify-center [&>a]:pointer-events-auto"
      />
      <div className="relative z-10 flex items-center gap-4">
        <Languages />
        {contact ? (
          <button
            type="button"
            onClick={() => openContact()}
            className={cn(
              "bg-ds-tint text-ds-on-tint active:opacity-ds-pressed flex h-10 cursor-pointer items-center rounded-full px-5 text-[15px] leading-5 font-semibold whitespace-nowrap transition",
              FOCUS,
            )}
            data-top-bar-contact
          >
            {t("place.page.contact")}
          </button>
        ) : null}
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
              "flex h-10 items-center rounded-full px-3 text-[15px] leading-5 font-semibold whitespace-nowrap transition xl:px-4",
              FOCUS,
              on
                ? "bg-ds-pink-950 text-ds-pink-200"
                : "text-ds-on-dark-muted hover:text-ds-on-dark",
            )}
          >
            {t(labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

function Languages() {
  const { active } = useGuestLanguage();
  return (
    <div className="text-ds-on-dark-muted flex items-center text-[13px] leading-[18px] font-semibold tracking-[0.04em]">
      {APP_LANGUAGES.map((code, i) => (
        <span key={code} className="flex items-center">
          {i > 0 && <span aria-hidden>/</span>}
          <button
            type="button"
            onClick={() => chooseLanguage(code)}
            aria-pressed={active === code}
            className={cn(
              "rounded-ds-xs flex h-10 cursor-pointer items-center px-1 uppercase",
              FOCUS,
              active === code
                ? "text-ds-pink-200"
                : "text-ds-on-dark-muted hover:text-ds-on-dark",
            )}
          >
            {code.slice(0, 2)}
          </button>
        </span>
      ))}
    </div>
  );
}
