"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Wordmark } from "../BrandHeader";
import { useLitTab } from "../use-lit-tab";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";

/** The top menu's height, for every box that fills the window under it. */
export const TOP_NAV_H = "4rem";

// THE TOP MENU (MESITA-6480, MESITA-6485): from md (768px) up, one 64px band
// across the window: the wordmark centred (MESITA-6492, Pato: "centralize
// the logo"), App at the right. Home and
// Search are one screen from md (MESITA-6489), so the band names neither
// (MESITA-6490, Pato 2026-12-09); the wordmark goes home. The
// lit item is ink and semibold with a 2px ink line under it; the others are
// muted. No Sign in and no Get the app (Pato 2026-12-09): App is the way to
// every Mesita app. Below md the phone header and the bottom bar stay.
// The band is dark (MESITA-6502, `.guest-dark`): ink, the words paper, so
// "ink" below reads as paper on it and Get the app is a white button.
export function TopNav() {
  const litTab = useLitTab();
  const t = useT();
  return (
    <header
      className="guest-web guest-dark border-border bg-card sticky top-0 z-40 hidden h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-8 border-b px-6 md:grid"
      data-guest-top-nav
    >
      <span aria-hidden />
      <Wordmark />
      <div className="flex h-full items-center gap-6 justify-self-end">
        <nav
          aria-label={t("guest.nav.label")}
          className="flex h-full items-stretch gap-8"
        >
          {NAV_ITEMS.filter((item) => item.tab === "app").map((item) => {
            const active = litTab === item.tab;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-primary relative flex items-center text-sm transition outline-none focus-visible:ring-2",
                  active
                    ? "text-foreground after:bg-foreground font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:content-['']"
                    : "text-muted-foreground hover:text-foreground font-medium",
                )}
              >
                {t(item.labelKey)}
              </Link>
            );
          })}
        </nav>
        {/* Get the app (MESITA-6494, Pato: "get app must also be on the
          header"): the ink button, to /app. */}
        <Link
          href={routeHref("app")}
          className="bg-foreground text-background focus-visible:ring-primary inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98]"
          data-get-app
        >
          {t("guest.getApp.button")}
        </Link>
      </div>
    </header>
  );
}
