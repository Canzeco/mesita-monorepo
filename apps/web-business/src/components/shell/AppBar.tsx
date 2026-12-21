"use client";

// The phone app's bar (MESITA-6641, Pato 2026-12-11: "always keep a header
// in business app with a link or button to download app for to manage
// place"). One thin blue strip on top of every page, signed in or out
// (blue #2563eb, MESITA-6691; the system's WebNav band since MESITA-7626:
// blue is Bid Credits only, and the web's one dark bar is ink):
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
    <div role="region" aria-label={t("tabs.label.mesitaApp")} className={cn("bg-ds-ink text-ds-on-dark", className)}>
      <div className="mx-auto flex min-h-15 w-full items-center gap-ds-md px-4 py-ds-sm sm:px-8 lg:px-12">
        <DeviceMobileIcon size={18} className="hidden shrink-0 sm:block" aria-hidden />
        <p className="text-ds-on-dark-muted min-w-0 flex-1 text-ds-footnote font-semibold sm:text-ds-subhead">{t("appbar.line")}</p>
        <a
          href={APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-ds-tint text-ds-on-tint inline-flex h-10 shrink-0 items-center rounded-ds-full px-ds-lg text-ds-subhead font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
        >
          {t("tabs.label.getTheApp")}
        </a>
      </div>
    </div>
  );
}
