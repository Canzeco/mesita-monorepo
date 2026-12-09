"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Smartphone } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { useLitTab } from "../use-lit-tab";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";

// THE TABLET'S MENU (MESITA-6431, MESITA-6442): the side menu as a 72px
// strip of icons, from md to lg. Home · Search · Sign in · About (About
// wears the Mesita mark), then Get the app as the strip's last button, with
// the phone mark. No labels: each item says its name to a screen reader
// (aria-label) and to a mouse (title).
//
// THE LOOK IS THE PHONE APP'S TAB (apps/mobile/src/components/tab-bar.tsx):
// a 20pt icon in a 32pt circle; the lit item is an ink circle with a paper
// icon. The phone app has no tablet layout, so this is its tab, stood up.
export function IconRail() {
  const pathname = usePathname() ?? "/";
  const litTab = useLitTab();
  const t = useT();
  const appHref = routeHref("app");
  const getApp = t("guest.getApp.button");
  return (
    <aside
      className="guest-web border-border bg-card sticky top-0 hidden h-dvh w-[72px] flex-col items-center border-r py-4 md:col-start-1 md:row-start-1 md:flex lg:hidden"
      data-guest-rail
    >
      <nav aria-label={t("guest.nav.label")} className="flex flex-col items-center gap-2">
        {NAV_ITEMS.map((item) => {
          const { Icon } = item;
          const label = t(item.labelKey);
          const active = litTab === item.tab;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={label}
              title={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-12 w-12 items-center justify-center rounded-xl transition",
                active ? "text-foreground" : "text-muted-foreground hover:bg-fill hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full transition",
                  active && "bg-primary text-primary-foreground",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
              </span>
            </Link>
          );
        })}
      </nav>
      <Link
        href={appHref}
        aria-label={getApp}
        title={getApp}
        aria-current={pathname === appHref ? "page" : undefined}
        className="bg-primary text-primary-foreground mt-auto flex h-11 w-11 items-center justify-center rounded-full transition hover:opacity-90"
        data-get-app="rail"
      >
        <Smartphone className="h-5 w-5" strokeWidth={2} aria-hidden />
      </Link>
    </aside>
  );
}
