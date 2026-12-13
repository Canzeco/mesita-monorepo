"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, type MouseEvent, type PointerEvent } from "react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Z_BOTTOM_NAV } from "./chrome";
import { useLitTab } from "./use-lit-tab";
import { NAV_ITEMS } from "./nav-items";
import { barShowsOn, routeHref } from "./routes";

// THE PHONE'S BOTTOM BAR (MESITA-6435, MESITA-6826): Create · Discover · App.
// Imported from the old guest web's BottomNav.tsx, its anonymous bar
// (MESITA-4246) with About added; the member bar, the avatar, the unseen
// bubble, the pending tab and analytics stayed behind (the web is
// browse-only and calls nothing to count a tap). Below md only: a tablet has
// the top bar (shell/TopBar, MESITA-6611).
export function BottomBar() {
  const pathname = usePathname() ?? "/";
  const litTab = useLitTab();
  const router = useRouter();
  const t = useT();
  // THE BAR NAVIGATES ON FINGER-DOWN, NOT ON CLICK (MESITA-2837, 2846): the
  // push leaves with the touch itself. The pointer click that follows is
  // swallowed here so it does not push twice; a keyboard click (no
  // pointerdown before it) still navigates through Link.
  const pushedByPointer = useRef(false);
  // ON THE PHOTO PAGE (/app, MESITA-6808) the bar is ink, so the photo's
  // black foot runs into it: white words, the lit item a white circle with
  // an ink icon (`.guest-photo-bar` in globals.css).
  const onPhoto = pathname === routeHref("app");
  return (
    <nav
      aria-label={t("guest.nav.label")}
      // A place owns the whole phone screen: the route map says where the
      // bar shows.
      hidden={!barShowsOn(pathname)}
      className={cn(
        // White like the header (MESITA-6686, `.guest-dark`): ink words, the
        // lit item an ink circle with a white icon.
        "guest-web guest-dark border-border bg-card/95 fixed inset-x-0 bottom-0 border-t px-0.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden",
        onPhoto && "guest-photo-bar",
        Z_BOTTOM_NAV,
      )}
      data-guest-bar
    >
      <div className="flex items-end justify-around">
        {NAV_ITEMS.map((item) => {
          const { Icon } = item;
          const label = t(item.labelKey);
          const active = litTab === item.tab;
          // THE LIT TAB IS UNMISTAKABLE (MESITA-3921): a solid white circle
          // with a wine icon, a semibold white label and a 4px bar on top.
          const className = cn(
            "type-meta relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-0.5 py-1 font-semibold transition",
            active
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground",
          );
          const here = pathname === item.href;
          const modified = (event: PointerEvent | MouseEvent) =>
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
          const down = (event: PointerEvent) => {
            // A modified press is the browser's (a new tab or window).
            if (event.button !== 0 || modified(event)) return;
            pushedByPointer.current = true;
            if (!here) router.push(item.href);
          };
          const click = (event: MouseEvent) => {
            // detail is 0 for a keyboard click: let Link navigate.
            const byPointer = pushedByPointer.current && event.detail > 0;
            pushedByPointer.current = false;
            if (byPointer || here) event.preventDefault();
          };
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onPointerDown={down}
              onClick={click}
              className={className}
            >
              {active && (
                <span className="bg-primary absolute -top-2 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full" />
              )}
              <span
                className={cn(
                  "relative flex h-8 w-8 items-center justify-center rounded-full transition",
                  active && "bg-primary text-primary-foreground",
                )}
              >
                {item.mark ? (
                  <Image
                    src={
                      active !== onPhoto
                        ? "/brand/mark-white.svg"
                        : "/brand/mark-black.svg"
                    }
                    alt=""
                    width={18}
                    height={18}
                    className={cn("size-[18px]", !active && "opacity-60")}
                  />
                ) : (
                  <Icon
                    className="h-5 w-5"
                    strokeWidth={active ? 2.25 : 1.75}
                  />
                )}
              </span>
              <span className="w-full truncate text-center">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
