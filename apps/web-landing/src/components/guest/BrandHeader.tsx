"use client";

import { ChevronRight, Mail, Menu, X } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";
import { NAV_ITEMS } from "./nav-items";
import { openContact } from "./shell/contact";
import { LanguageSwitch } from "./shell/TopBar";
import { useLitTab } from "./use-lit-tab";

const FOCUS =
  "rounded-ds-sm outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200";
const BAND = cn(
  "flex shrink-0 items-center justify-between pr-1.5 pl-4",
  HEADER_BAND_HEIGHT,
);
const ICON_BUTTON = cn(
  "text-ds-on-dark grid size-11 cursor-pointer place-items-center",
  FOCUS,
);

/** Contact in the open menu, drawn as the language under it. */
const SECOND_ROW =
  "text-ds-on-dark focus-visible:ring-ds-pink-200 flex h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-[17px] font-semibold tracking-[-0.01em] transition-colors outline-none hover:bg-white/10 focus-visible:ring-2";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  56px `ink` band (MESITA-7442, as the wide top bar): the word "mesita."
 *  at the left, a link to the Guide, and the menu button at the right, open
 *  or closed. The four names open over the whole screen; under them, smaller,
 *  Contact and the other language (Pato, 2026-12-30, MESITA-8168: "ese
 *  Contact mándalo al menú secundario también"). Sticky by
 *  default; a page that lays it over a photo passes its own position in
 *  `className`. */
export function PhoneMesitaHeader({ className }: { className?: string }) {
  const t = useT();
  const lit = useLitTab();
  // The browser's own modal: it holds the focus and closes on Escape.
  const menu = useRef<HTMLDialogElement | null>(null);
  const close = () => menu.current?.close();
  return (
    <header
      className={cn(
        "guest-web bg-ds-ink text-ds-on-dark sticky top-0 z-40 lg:hidden",
        BAND,
        className,
      )}
      data-phone-mesita-header
    >
      <HomeLink />
      <button
        type="button"
        onClick={() => menu.current?.showModal()}
        aria-label={t("guest.nav.open")}
        aria-haspopup="dialog"
        className={ICON_BUTTON}
        data-open-menu
      >
        <Menu aria-hidden className="size-6" />
      </button>
      <dialog
        ref={menu}
        aria-label={t("guest.nav.label")}
        className="guest-web bg-ds-ink text-ds-on-dark m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain lg:hidden"
      >
        <div className={BAND}>
          <HomeLink onPress={close} />
          <button
            type="button"
            onClick={close}
            aria-label={t("guest.nav.close")}
            className={ICON_BUTTON}
          >
            <X aria-hidden className="size-6" />
          </button>
        </div>
        <nav aria-label={t("guest.nav.label")} className="px-5 pt-5">
          {NAV_ITEMS.map(({ href, labelKey, tab }) => (
            <Link
              key={href}
              href={href}
              onClick={close}
              aria-current={lit === tab ? "page" : undefined}
              className={cn(
                "flex min-h-[68px] items-center justify-between border-b border-white/15 text-[30px] leading-9 font-bold tracking-[-0.04em]",
                "focus-visible:ring-ds-pink-200 outline-none focus-visible:ring-2",
                lit === tab ? "text-ds-pink-200" : "text-ds-on-dark",
              )}
            >
              {t(labelKey)}
              <ChevronRight aria-hidden className="size-6 shrink-0" />
            </Link>
          ))}
        </nav>
        <div className="flex flex-col items-start gap-1 px-2 pt-5 pb-6">
          <button
            type="button"
            onClick={() => {
              close();
              openContact("general");
            }}
            className={SECOND_ROW}
            data-get-in-touch="general"
          >
            <Mail aria-hidden className="size-[17px]" />
            {t("guest.apps.investors.raise.send")}
          </button>
          <LanguageSwitch className="h-11 text-[17px]" />
        </div>
      </dialog>
    </header>
  );
}

function HomeLink({ onPress }: { onPress?: () => void }) {
  return (
    <Link
      href="/discover"
      onClick={onPress}
      aria-label="Mesita"
      className={cn("flex h-11 items-center", FOCUS)}
      data-home-wordmark
    >
      <Wordmark />
    </Link>
  );
}
