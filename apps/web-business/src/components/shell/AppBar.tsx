"use client";

// The phone app's banner (MESITA-7642, Pato 2026-12-21: "in web, add like a
// header pink or something saying to download mobile version"; first as a
// bar in MESITA-6641, hidden by MESITA-7225 while the app was deprecated).
//
// One thin strip in the design system's tint (Mesita pink, ink words per
// --ds-on-tint) on top of every page, signed in or out, in the console's
// language, led by a phone icon (MESITA-7651). It reads "Mesita Business
// for iPhone and Android." and never "coming soon" (MESITA-7678, Pato
// 2026-12-22: "no lo pongas como coming soon, ponlo así y pon como get
// app"), then:
//   - with Mesita Business's store addresses set (lib/business-app-stores.ts,
//     the env values web-landing reads): an ink App Store / Google Play
//     button per live store, each opening its store in a new tab;
//   - with none: one ink Get the app button to Mesita Business's listing on
//     mesita.ai (/business-portal), where the store buttons will be.
// It has no close mark (MESITA-7678: "no se debería poder cerrar"): it shows
// always, also on a browser that closed the earlier one. It shows on a
// phone's browser too: that is where the app would go.
//
// Three mounts, each inside a language provider: the sign-in page (SignIn.tsx),
// the sign-in hop (auth/post-signin/loading.tsx) and the console frame
// (BusinessShell, in the page column beside the rail, above the phone's top
// bar). In the console it stays at the top while the page scrolls
// (MESITA-6722) and never covers the menu.

import { AppleLogoIcon, DeviceMobileIcon, GooglePlayLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { BUSINESS_APP_STORE_URL, BUSINESS_PLAY_STORE_URL } from "@/lib/business-app-stores";
import { CONSUMER_URL } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** Mesita Business's listing on mesita.ai: where Get the app goes until a store address is set. */
const LISTING_URL = `${CONSUMER_URL}/business-portal`;

const BUTTON =
  "bg-ds-ink text-ds-on-dark inline-flex h-9 shrink-0 items-center gap-1.5 rounded-ds-full px-3 text-ds-footnote font-semibold whitespace-nowrap transition-opacity hover:opacity-90 sm:px-ds-md";

export function AppBar({ className }: { className?: string }) {
  const t = useT();
  const stores = [
    BUSINESS_APP_STORE_URL && { href: BUSINESS_APP_STORE_URL, label: t("appbar.label.appStore"), Icon: AppleLogoIcon },
    BUSINESS_PLAY_STORE_URL && { href: BUSINESS_PLAY_STORE_URL, label: t("appbar.label.googlePlay"), Icon: GooglePlayLogoIcon },
  ].filter((s) => !!s);
  return (
    <div role="region" aria-label={t("tabs.label.mesitaApp")} className={cn("bg-ds-tint text-ds-on-tint", className)}>
      <div className="flex min-h-12 w-full items-center gap-ds-sm py-ds-xs pr-4 pl-4 sm:gap-ds-md sm:px-8 lg:px-12">
        {/* A phone leads the line (MESITA-7651, Pato: "like a mobile icon"), so it reads as the phone app's at a glance. */}
        <DeviceMobileIcon size={20} weight="bold" aria-hidden className="shrink-0" />
        <p className="min-w-0 flex-1 text-ds-footnote font-semibold sm:text-ds-subhead">{t("appbar.line")}</p>
        {stores.map(({ href, label, Icon }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={BUTTON}>
            <Icon size={16} weight="fill" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
            <span className="sr-only sm:hidden">{label}</span>
          </a>
        ))}
        {stores.length === 0 && (
          <a href={LISTING_URL} target="_blank" rel="noopener noreferrer" className={BUTTON}>
            {t("appbar.get")}
          </a>
        )}
      </div>
    </div>
  );
}
