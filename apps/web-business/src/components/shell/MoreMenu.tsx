"use client";

import Link from "next/link";
import { ArrowsLeftRightIcon, BuildingsIcon, ListIcon, SignOutIcon, TranslateIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { authSignOut } from "@/app/auth/actions";
import { ACCOUNT, CONSUMER_URL } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { LANGUAGE_NAMES } from "@/i18n/languages";
import { useLanguage, useT } from "@/i18n/useT";
import { RAIL_ROW } from "./RailRow";
import type { ShellPerson } from "./shell-menu";
import { POPOVER, POPOVER_ROW, usePopover } from "./use-popover";

/** More, the one row at the menu's foot (Pato, 2026-12-19, MESITA-7465: "I
 *  don't like the bottom"; it was Organization and Account over a hairline).
 *  It opens who is signed in, then Organization, Account, Language, Open
 *  Mesita and Sign out. Lit on the Organization and Account pages. */
export function MoreMenu({
  pathname,
  person,
  organization,
  lit,
}: {
  pathname: string;
  person: ShellPerson;
  /** Null: no organization to open and none to name. */
  organization: { label: string; href: string; badge: string | null } | null;
  lit: boolean;
}) {
  const t = useT();
  const { enabled, choice, language } = useLanguage();
  const { open, box, toggle, close } = usePopover(pathname);
  const news = organization?.badge ?? null;
  return (
    <div ref={box} className="relative shrink-0">
      {open ? (
        <div className={cn(POPOVER, "bottom-full mb-2")}>
          {person.name || person.email ? (
            <div className="border-border mb-2 flex flex-col gap-0.5 border-b px-3 pt-2 pb-3">
              {person.name ? <span className="text-foreground truncate text-[0.9375rem] font-bold">{person.name}</span> : null}
              {person.email ? <span className="text-muted-foreground truncate text-[0.8125rem]">{person.email}</span> : null}
            </div>
          ) : null}
          {organization ? (
            <Link href={organization.href} onClick={close} className={POPOVER_ROW}>
              <BuildingsIcon size={20} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{organization.label}</span>
              {organization.badge ? <span className="text-(--rail-link) shrink-0 text-[0.8125rem] font-medium">{organization.badge}</span> : null}
            </Link>
          ) : null}
          <Link href={ACCOUNT} onClick={close} className={POPOVER_ROW}>
            <UserCircleIcon size={20} aria-hidden />
            {t("common.label.account")}
          </Link>
          {/* The picker itself is on Account (MESITA-5825); hidden with it. */}
          {enabled ? (
            <Link href={ACCOUNT} onClick={close} className={POPOVER_ROW}>
              <TranslateIcon size={20} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t("language.title")}</span>
              <span className="text-muted-foreground shrink-0 text-[0.8125rem]">{choice ? LANGUAGE_NAMES[choice] : `${t("language.browser")}: ${LANGUAGE_NAMES[language]}`}</span>
            </Link>
          ) : null}
          <a href={CONSUMER_URL} className={POPOVER_ROW}>
            <ArrowsLeftRightIcon size={20} aria-hidden />
            {t("tabs.label.openMesita")}
          </a>
          <form action={authSignOut} className="border-border mt-2 flex flex-col border-t pt-2">
            <button type="submit" className={POPOVER_ROW}>
              <SignOutIcon size={20} aria-hidden />
              {t("tabs.label.signOut")}
            </button>
          </form>
        </div>
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={news ? `${t("tabs.label.more")}: ${news}` : t("tabs.label.more")}
        className={cn(RAIL_ROW, "w-full text-left", lit || open ? "bg-muted font-bold" : "hover:bg-muted/60")}
      >
        <span className="flex w-6 shrink-0 justify-center">
          <ListIcon size={24} weight={lit || open ? "bold" : "regular"} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate">{t("tabs.label.more")}</span>
        {news ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
      </button>
    </div>
  );
}
