"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Wordmark } from "../BrandHeader";
import { GetAppButton } from "../GetAppButton";
import { useLitTab } from "../use-lit-tab";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";

/** The top menu's height, for every box that fills the window under it. */
export const TOP_NAV_H = "4rem";

// THE TOP MENU (MESITA-6480, Pato 2026-12-09: "try using a top menu instead.
// lateral menu really looks like shit"): from md (768px) up, one 64px band
// across the window in place of the side menu and the tablet's icon rail.
//
//   Mesita Beta   Home  Search  About                [Sign in] [Get the app]
//
// The lit item is ink and semibold with a 2px ink line under it; the others
// are muted. Sign in opens /app (the web never signs anyone in); Get the app
// is the ink button. Below md the phone header and the bottom bar stay.
export function TopNav() {
  const litTab = useLitTab();
  const t = useT();
  return (
    <header
      className="guest-web border-border bg-card sticky top-0 z-40 hidden h-16 shrink-0 items-center gap-8 border-b px-6 md:flex"
      data-guest-top-nav
    >
      <Wordmark />
      <nav aria-label={t("guest.nav.label")} className="flex h-full items-stretch gap-6">
        {NAV_ITEMS.filter((item) => item.tab !== "sign").map((item) => {
          const active = litTab === item.tab;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-visible:ring-primary relative flex items-center text-sm transition outline-none focus-visible:ring-2",
                active
                  ? "text-foreground font-semibold after:bg-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:content-['']"
                  : "text-muted-foreground hover:text-foreground font-medium",
              )}
            >
              {t(item.labelKey)}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <Link
          href={routeHref("app")}
          aria-current={litTab === "sign" ? "page" : undefined}
          className="border-border text-foreground hover:bg-fill focus-visible:ring-primary flex h-11 items-center rounded-xl border px-4 text-sm font-semibold transition outline-none focus-visible:ring-2"
          data-top-sign
        >
          {t("guest.nav.sign")}
        </Link>
        <GetAppButton variant="bar" />
      </div>
    </header>
  );
}
