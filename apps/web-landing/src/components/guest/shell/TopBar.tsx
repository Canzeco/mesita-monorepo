"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { chooseLanguage, useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { APP_LANGUAGES } from "@/i18n/language";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { WRAP } from "../pitch/look";
import { routeHref, type GuestTab } from "../routes";
import { useLitTab } from "../use-lit-tab";
import { openContact } from "./contact";

// THE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the top …
// when wide, put [it] on the top"). One bar in two looks, with the same items
// in the same order (nav-items.ts), the languages (EN / ES, a choice kept in
// a cookie) and Contact (contact.ts):
//
//   dark   the design system's WebNav (MESITA-7625), as Pato chose it
//          (MESITA-7442: "try kind dark", "I like D"): an `ink` band, from lg
//          only. 64px tall, not the spec's 60: every wide page's height is
//          the window less 4rem (WIDE_PAGE_H).
//   light  For Consumers, For Businesses and For Investors (MESITA-8114,
//          designs/three-pages): white, ink words, a grey pill on the page
//          you are on, a hairline once the page scrolls. It is there at
//          every width: under lg only the mark and Contact, because the
//          bottom bar holds the pages.
//
// Below lg every other page draws its own phone header (MESITA-7103, Pato
// 2026-12-15: "if the screen is narrow, bottom menu").

const LIGHT: ReadonlySet<GuestTab> = new Set([
  "consumerApp",
  "businessPortal",
  "investors",
]);

const FOCUS = {
  dark: "outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200",
  light: "outline-none focus-visible:ring-2 focus-visible:ring-ds-ink",
};

type Look = keyof typeof FOCUS;

export function TopBar() {
  const lit = useLitTab();
  return lit && LIGHT.has(lit) ? <LightBar lit={lit} /> : <DarkBar lit={lit} />;
}

function DarkBar({ lit }: { lit: GuestTab | null }) {
  const t = useT();
  return (
    <header
      className="guest-web bg-ds-ink text-ds-on-dark-muted sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between px-6 lg:flex xl:px-8"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className={cn(
          "rounded-ds-sm text-ds-on-dark relative z-10 flex items-center gap-2 py-1 text-[22px] tracking-[-0.03em]",
          FOCUS.dark,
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
        look="dark"
        lit={lit}
        className="pointer-events-none absolute inset-x-0 flex justify-center [&>a]:pointer-events-auto"
      />
      <div className="relative z-10 flex items-center gap-4">
        <Languages look="dark" />
        <button
          type="button"
          onClick={openContact}
          className={cn(
            "bg-ds-tint text-ds-on-tint active:opacity-ds-pressed flex h-10 cursor-pointer items-center rounded-full px-5 text-[15px] leading-5 font-semibold whitespace-nowrap transition",
            FOCUS.dark,
          )}
          data-top-bar-contact
        >
          {t("place.page.contact")}
        </button>
      </div>
    </header>
  );
}

function LightBar({ lit }: { lit: GuestTab }) {
  const t = useT();
  const scrolled = useScrolled();
  return (
    <header
      className={cn(
        "guest-web bg-ds-paper text-ds-ink sticky top-0 z-40 w-full shrink-0 transition-shadow",
        scrolled && "shadow-[0_1px_0_var(--ds-separator)]",
      )}
      data-guest-top-bar
      data-light-header
    >
      <div
        className={cn(
          WRAP,
          "grid h-14 grid-cols-[1fr_auto] items-center gap-3 lg:h-[72px] lg:w-[calc(100%-48px)] lg:grid-cols-[1fr_auto_1fr] xl:w-[calc(100%-80px)]",
        )}
      >
        <Link
          href={routeHref("discover")}
          aria-label="Mesita"
          className={cn(
            "rounded-ds-sm flex items-center gap-2 justify-self-start py-1",
            FOCUS.light,
          )}
          data-home-wordmark
        >
          <span
            aria-hidden
            className="bg-ds-tint size-7 [mask:url(/brand/mark-color.svg)_center/contain_no-repeat]"
          />
          <span
            aria-hidden
            className="bg-ds-ink h-[22px] w-[95px] [mask:url(/brand/wordmark-black.svg)_left/contain_no-repeat]"
          />
        </Link>
        <Pages look="light" lit={lit} className="hidden lg:flex" />
        <div className="flex items-center gap-2 justify-self-end">
          <Languages look="light" className="hidden lg:flex" />
          <button
            type="button"
            onClick={openContact}
            className={cn(
              "hover:bg-ds-page -mr-3 flex h-11 cursor-pointer items-center rounded-full px-3 text-[15px] leading-5 font-semibold whitespace-nowrap",
              FOCUS.light,
            )}
            data-top-bar-contact
          >
            {t("place.page.contact")}
          </button>
        </div>
      </div>
    </header>
  );
}

const PAGE_ON = {
  dark: "bg-ds-pink-950 text-ds-pink-200",
  light: "bg-ds-page text-ds-ink",
};
const PAGE_OFF = {
  dark: "text-ds-on-dark-muted hover:text-ds-on-dark",
  light: "text-ds-muted hover:text-ds-ink",
};

function Pages({
  look,
  lit,
  className,
}: {
  look: Look;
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
              FOCUS[look],
              on ? PAGE_ON[look] : PAGE_OFF[look],
            )}
          >
            {t(labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

function Languages({ look, className }: { look: Look; className?: string }) {
  const { active } = useGuestLanguage();
  const on = { dark: "text-ds-pink-200", light: "text-ds-ink" };
  const off = {
    dark: "text-ds-on-dark-muted hover:text-ds-on-dark",
    light: "text-ds-muted hover:text-ds-ink",
  };
  return (
    <div
      className={cn(
        "flex items-center text-[13px] leading-[18px] font-semibold tracking-[0.04em]",
        look === "dark" ? "text-ds-on-dark-muted" : "text-ds-muted",
        className,
      )}
    >
      {APP_LANGUAGES.map((code, i) => (
        <span key={code} className="flex items-center">
          {i > 0 && <span aria-hidden>/</span>}
          <button
            type="button"
            onClick={() => chooseLanguage(code)}
            aria-pressed={active === code}
            className={cn(
              "rounded-ds-xs flex h-10 cursor-pointer items-center px-1 uppercase",
              FOCUS[look],
              active === code ? on[look] : off[look],
              look === "light" &&
                active === code &&
                "underline underline-offset-4",
            )}
          >
            {code.slice(0, 2)}
          </button>
        </span>
      ))}
    </div>
  );
}

/** Has the window left its top? */
function useScrolled(): boolean {
  return useSyncExternalStore(
    (changed) => {
      window.addEventListener("scroll", changed, { passive: true });
      return () => window.removeEventListener("scroll", changed);
    },
    () => window.scrollY > 4,
    () => false,
  );
}
