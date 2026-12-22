"use client";

// The phone app's banner (MESITA-7642, Pato 2026-12-21: "in web, add like a
// header pink or something saying to download mobile version"; first as a
// bar in MESITA-6641, hidden by MESITA-7225 while the app was deprecated).
//
// One thin strip in the design system's tint (Mesita pink, ink words per
// --ds-on-tint) on top of every page, signed in or out, in the console's
// language, led by a phone icon (MESITA-7651):
//   - with Mesita Business's store addresses set (lib/business-app-stores.ts,
//     the env values web-landing reads): "Get Mesita Business on your
//     phone." and an ink App Store / Google Play button per live store, each
//     opening its store in a new tab;
//   - with none: "Mesita Business for iPhone and Android: coming soon." and
//     no buttons.
// A close mark hides it for good on this browser (localStorage). It shows on
// a phone's browser too: that is where the app would go.
//
// Three mounts, each inside a language provider: the sign-in page (SignIn.tsx),
// the sign-in hop (auth/post-signin/loading.tsx) and the console frame
// (BusinessShell, in the page column beside the rail, above the phone's top
// bar). In the console it stays at the top while the page scrolls
// (MESITA-6722) and never covers the menu.

import { useSyncExternalStore } from "react";
import { AppleLogoIcon, DeviceMobileIcon, GooglePlayLogoIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { BUSINESS_APP_STORE_URL, BUSINESS_PLAY_STORE_URL } from "@/lib/business-app-stores";
import { cn } from "@/lib/utils";

const DISMISSED_KEY = "mesita.business.appBanner.dismissed";
const listeners = new Set<() => void>();
let hiddenThisPage = false;

function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

function dismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function dismiss() {
  try {
    window.localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // Private mode: it still closes for this page.
  }
  hiddenThisPage = true;
  listeners.forEach((fn) => fn());
}

export function AppBar({ className }: { className?: string }) {
  const t = useT();
  // The server draws nothing, so a browser that closed it never sees it flash.
  const hidden = useSyncExternalStore(subscribe, () => hiddenThisPage || dismissed(), () => true);
  if (hidden) return null;
  const stores = [
    BUSINESS_APP_STORE_URL && { href: BUSINESS_APP_STORE_URL, label: t("appbar.label.appStore"), Icon: AppleLogoIcon },
    BUSINESS_PLAY_STORE_URL && { href: BUSINESS_PLAY_STORE_URL, label: t("appbar.label.googlePlay"), Icon: GooglePlayLogoIcon },
  ].filter((s) => !!s);
  return (
    <div role="region" aria-label={t("tabs.label.mesitaApp")} className={cn("bg-ds-tint text-ds-on-tint", className)}>
      <div className="flex min-h-12 w-full items-center gap-ds-sm py-ds-xs pr-1.5 pl-4 sm:gap-ds-md sm:pr-5.5 sm:pl-8 lg:pr-9.5 lg:pl-12">
        {/* A phone leads the line (MESITA-7651, Pato: "like a mobile icon"), so it reads as the phone app's at a glance. */}
        <DeviceMobileIcon size={20} weight="bold" aria-hidden className="shrink-0" />
        <p className="min-w-0 flex-1 text-ds-footnote font-semibold sm:text-ds-subhead">
          {stores.length ? t("appbar.line") : t("appbar.soon")}
        </p>
        {stores.map(({ href, label, Icon }) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-ds-ink text-ds-on-dark inline-flex h-9 shrink-0 items-center gap-1.5 rounded-ds-full px-3 text-ds-footnote font-semibold whitespace-nowrap transition-opacity hover:opacity-90 sm:px-ds-md"
          >
            <Icon size={16} weight="fill" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
            <span className="sr-only sm:hidden">{label}</span>
          </a>
        ))}
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("common.label.close")}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-ds-full transition-colors hover:bg-ds-ink/10"
        >
          <XIcon size={16} weight="bold" aria-hidden />
        </button>
      </div>
    </div>
  );
}
