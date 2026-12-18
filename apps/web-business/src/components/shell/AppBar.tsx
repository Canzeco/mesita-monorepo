"use client";

// The phone app's bar (MESITA-6641, Pato 2026-12-11: "always keep a header
// in business app with a link or button to download app for to manage
// place"). One thin blue strip on top of every page, signed in or out
// (#2563eb, MESITA-6691, Pato: "make this alert blue, not pink"; it was the
// brand pink):
// a short line, in the console's language (appbar.line), and a white
// "Get the app" pill to mesita.ai/business-portal, the Mesita Business listing,
// whose store buttons read Mesita Business's store addresses (MESITA-6835;
// the apps split in MESITA-6832), so nothing here changes when they land.
//
// Three mounts, each inside a language provider: the sign-in page (SignIn.tsx),
// the sign-in hop (auth/post-signin/loading.tsx) and the console frame
// (BusinessShell, in the page column beside the rail, above the phone's top
// bar). In the console it stays at the top while the page scrolls
// (MESITA-6722) and never covers the menu. The button
// is an English literal, as every button is (src/i18n); it opens a new tab
// so the console stays where it was.

import { DeviceMobileIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { BUSINESS_APP_OPEN } from "@/lib/business-app-open";
import { cn } from "@/lib/utils";

/** The Mesita Business listing, with its store buttons (web-landing's /business). */
const APP_URL = "https://mesita.ai/business-portal";

export function AppBar({ className }: { className?: string }) {
  const t = useT();
  // The app is later (MESITA-7225): no bar, the code stays.
  if (!BUSINESS_APP_OPEN) return null;
  return (
    <div role="region" aria-label={t("tabs.label.mesitaApp")} className={cn("bg-[#2563eb] text-white", className)}>
      <div className="mx-auto flex min-h-11 w-full items-center gap-3 px-4 py-1.5 sm:px-8 lg:px-12">
        <DeviceMobileIcon size={18} className="hidden shrink-0 sm:block" aria-hidden />
        <p className="min-w-0 flex-1 text-xs leading-snug font-medium sm:text-sm">{t("appbar.line")}</p>
        <a
          href={APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-card text-foreground hover:bg-card/90 inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-xs font-semibold whitespace-nowrap transition-colors"
        >
          {t("tabs.label.getTheApp")}
        </a>
      </div>
    </div>
  );
}
