"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, type MouseEvent, type PointerEvent } from "react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Z_BOTTOM_NAV } from "./chrome";
import { useKeyboardOpen } from "./use-keyboard-open";
import { useLitTab } from "./use-lit-tab";
import { NAV_ITEMS } from "./nav-items";
import { barShowsOn } from "./routes";

// THE PHONE'S BOTTOM BAR (MESITA-6435, MESITA-6826): Discover · Add ·
// Referrals · For Consumers · For Businesses (nav-items.ts). The web is browse-only and counts no
// tap. Below lg (MESITA-7103, Pato 2026-12-15: "if the
// screen is narrow, bottom menu"); from lg it is the top bar (shell/TopBar).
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
  // The keyboard covers the screen's foot: the bar steps aside while it is
  // up and returns when it goes (MESITA-6848).
  const typing = useKeyboardOpen();
  return (
    <nav
      aria-label={t("guest.nav.label")}
      hidden={typing}
      className={cn(
        // Dark plum on the web (MESITA-7442, Pato 2026-12-18, as the wide
        // top bar; the wine bar of MESITA-6891 is gone): pale words, the lit
        // item a pink circle with a plum icon.
        "guest-web fixed border-t-[#3a2a33] bg-[#191116] text-[#d4c9cf] inset-x-0 bottom-0 border-t px-0.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden",
        // A place owns the whole phone screen (routes.ts says where the bar
        // shows); from md it is a modal, so the bar stays under its dim.
        !barShowsOn(pathname) && "max-md:hidden",
        Z_BOTTOM_NAV,
      )}
      data-guest-bar
    >
      <div className="flex items-end justify-around">
        {NAV_ITEMS.filter((item) => !item.wideOnly).map((item) => {
          const { Icon } = item;
          const label = t(item.labelKey);
          const active = litTab === item.tab;
          // THE LIT TAB IS UNMISTAKABLE (MESITA-3921): a solid pink circle
          // with a plum icon, a semibold pink label and a 4px bar on top.
          // Each item is as wide as its word, so "For Businesses" fits on a
          // small phone (MESITA-7264).
          const className = cn(
            "type-meta relative flex min-w-0 flex-auto flex-col items-center gap-1 rounded-lg px-0.5 py-1 font-semibold transition",
            active ? "text-[#ff9dc0]" : "text-[#d4c9cf] hover:text-white",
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
                <span className="absolute -top-2 bg-[#ff5c97] left-1/2 h-1 w-8 -translate-x-1/2 rounded-full" />
              )}
              <span
                className={cn(
                  "relative flex h-8 w-8 items-center justify-center rounded-full transition",
                  active && "bg-[#ff5c97] text-[#191116]",
                )}
              >
                <Icon
                  className="h-5 w-5"
                  strokeWidth={active ? 2.25 : 1.75}
                />
              </span>
              <span className="w-full truncate text-center">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
