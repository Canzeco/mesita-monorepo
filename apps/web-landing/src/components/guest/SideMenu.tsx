"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Wordmark } from "./BrandHeader";
import { GetAppButton } from "./GetAppButton";
import { NAV_ITEMS } from "./nav-items";
import { tabFor } from "./routes";

// THE DESKTOP'S SIDE MENU (MESITA-6431, MESITA-6435): the left column of
// three, 240px, from lg up. The wordmark, then Home · Search · Sign in ·
// About (the bottom bar's four, as rows), and Get the app pinned at the
// bottom. The lit row is the bar's lit tab: an ink circle, a paper icon.
export function SideMenu() {
  const pathname = usePathname() ?? "/";
  const t = useT();
  return (
    <aside
      className="guest-web border-border bg-card sticky top-0 hidden h-dvh flex-col border-r px-3 pt-4 pb-4 lg:flex"
      data-guest-menu
    >
      <div className="flex h-14 items-center px-3">
        <Wordmark />
      </div>
      <nav aria-label={t("guest.nav.label")} className="mt-4 flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const { Icon } = item;
          const active = tabFor(pathname) === item.tab;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-12 items-center gap-3 rounded-xl px-3 text-base font-semibold transition",
                active ? "text-foreground" : "text-muted-foreground hover:bg-fill hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition",
                  active && "bg-primary text-primary-foreground",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
              </span>
              <span className="truncate">{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto px-1">
        <GetAppButton variant="menu" />
      </div>
    </aside>
  );
}
