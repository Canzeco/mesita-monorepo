"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";
import { NAV_ITEMS } from "./nav-items";
import { useLitTab } from "./use-lit-tab";

const FOCUS =
  "rounded-ds-sm outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  56px `ink` band (MESITA-7442, as the wide top bar): the word "mesita."
 *  at the left, a link to the Guide, and the menu at the right as three
 *  words (MESITA-8156; the bottom bar is gone, so the page has the whole
 *  screen under it). Sticky by default; a page that lays it over a photo
 *  passes its own position in `className`. */
export function PhoneMesitaHeader({ className }: { className?: string }) {
  const t = useT();
  const lit = useLitTab();
  return (
    <header
      className={cn(
        "guest-web bg-ds-ink text-ds-on-dark sticky top-0 z-40 flex shrink-0 items-center justify-between gap-2 pr-3 pl-4 min-[390px]:gap-3 lg:hidden",
        HEADER_BAND_HEIGHT,
        className,
      )}
      data-phone-mesita-header
    >
      <Link
        href="/discover"
        aria-label="Mesita"
        className={cn("flex h-11 items-center", FOCUS)}
        data-home-wordmark
      >
        <Wordmark />
      </Link>
      <nav
        aria-label={t("guest.nav.label")}
        className="flex items-center gap-1 min-[390px]:gap-3"
      >
        {NAV_ITEMS.map(({ href, labelKey, tab }) => (
          <Link
            key={href}
            href={href}
            aria-current={lit === tab ? "page" : undefined}
            className={cn(
              // Small enough for "Productos" and "Nosotros" on a 320px phone.
              "flex h-11 items-center px-0.5 text-[13px] leading-5 font-semibold whitespace-nowrap min-[360px]:px-1 min-[360px]:text-[14px] min-[390px]:text-[15px]",
              FOCUS,
              lit === tab ? "text-ds-on-dark" : "text-ds-on-dark-muted",
            )}
          >
            {t(labelKey)}
          </Link>
        ))}
      </nav>
    </header>
  );
}
