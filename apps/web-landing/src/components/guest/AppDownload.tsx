"use client";

import { ChevronRight, Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/app-stores";
import { PhotoPage } from "./PhotoPage";

// /app, THE CONSUMERS PAGE: the menu's Consumers row, the phone's App tab and
// the one address the QR points at. One photo with the words on it since
// MESITA-6804 (PhotoPage); the pill, the store card and the four tiles are
// gone.
//
// The store boxes live on in the Get the app modal (app/AppDialogs). Until a
// store address is set (lib/app-stores.ts, MESITA-6620; Pato sets it on launch
// day, MESITA-6443) a box wears a white Soon pill and links nothing. Set, it
// links its store and names it in plain text ("Download on the App Store",
// "Get it on Google Play"); the official badge files come on launch day.

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

/** One store on the plum band: a white hairline box, a white Soon pill
 *  until the store is live. */
function StoreBox({ name, line, href, soon }: { name: string; line: string; href?: string; soon: string }) {
  const className =
    "flex min-h-16 items-center gap-3 rounded-[10px] border border-white/30 bg-white/10 px-3.5 py-2.5 text-white";
  const inner: ReactNode = (
    <>
      <Smartphone className="h-[22px] w-[22px] shrink-0" strokeWidth={2} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{name}</span>
        <span className="text-[13px] text-white/85">{line}</span>
      </span>
      {href ? (
        <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden />
      ) : (
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[var(--brand-pink-950)]">
          {soon}
        </span>
      )}
    </>
  );
  if (!href)
    return (
      <span role="link" aria-disabled="true" className={className} data-store-button>
        {inner}
      </span>
    );
  return (
    <a
      href={href}
      className={`${className} ${FOCUS} transition hover:border-white focus-visible:ring-white focus-visible:ring-offset-[var(--brand-pink-950)]`}
      data-store-button
    >
      {inner}
    </a>
  );
}

/** The two stores, for the app modals' plum top (AppDialogs, MESITA-6664). */
export function StoreBoxes({ className }: { className?: string }) {
  const t = useT();
  const soon = t("guest.apps.soon");
  return (
    <div className={className}>
      <StoreBox
        name={t("guest.apps.iphone")}
        line={t(APP_STORE_URL ? "guest.apps.appStore" : "guest.apps.appStoreLine")}
        href={APP_STORE_URL || undefined}
        soon={soon}
      />
      <StoreBox
        name={t("guest.apps.android")}
        line={t(PLAY_STORE_URL ? "guest.apps.playStore" : "guest.apps.playStoreLine")}
        href={PLAY_STORE_URL || undefined}
        soon={soon}
      />
    </div>
  );
}

/** The Consumers page (MESITA-6804): friends at dinner, the title, what the
 *  app does in one line, the QR. `embedded` under a link's hand-off or a
 *  Referrals code. */
export function AppDownload({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  return (
    <PhotoPage
      photo="/guest/consumers.webp"
      title={t("guest.apps.heroTitle")}
      line={t("guest.apps.heroLine")}
      soon={t("guest.apps.soonLine")}
      bar
      legal
      embedded={embedded}
      data-guest-app
    />
  );
}
