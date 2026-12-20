"use client";

import Link from "next/link";
import { BuildingsIcon, CaretUpIcon, CheckIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { PlaceGroup, Switcher } from "./shell-menu";
import { POPOVER, POPOVER_ROW, usePopover } from "./use-popover";
import { word } from "@/i18n/word";

function Photo({ src, size = "size-7" }: { src: string | null; size?: "size-6" | "size-7" }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn(size, "shrink-0 rounded-full object-cover")} />
  ) : (
    <span className={cn(size, "bg-(--rail-pill) text-foreground flex shrink-0 items-center justify-center rounded-full")}>
      <StorefrontIcon size={14} aria-hidden />
    </span>
  );
}

// A plain row, its photo and words in line with the pages' icons and words
// (MESITA-7493; a box in MESITA-7476, while it sat on top of them).
const ROW = "flex min-h-16 w-full items-center gap-4 rounded-xl px-3 py-2.5 text-left transition-colors";

/** The place switcher, at the menu's foot (MESITA-7493):
 *  the open place by a 24px photo, its name, its organization under it and a
 *  caret. It opens, upward, a list of every place you run, grouped by organization,
 *  then Add a place and Organization, the open place's (Pato, 2026-12-19,
 *  MESITA-7466: it was inside More, which he hated). With no place it is one link: add your first, or for
 *  Mesita staff, choose one. */
export function PlaceSwitcher({
  s,
  pathname,
  groups,
  addHref,
  allHref,
  organization,
  account,
}: {
  s: Switcher;
  pathname: string;
  groups: PlaceGroup[];
  addHref: string;
  /** Mesita staff open any place from the Places page. */
  allHref: string | null;
  /** Null: no organization to open and none to name. `badge`: it is offered to you. */
  organization: { label: string; href: string; badge: string | null } | null;
  /** You: the last row of the list (Pato, 2026-12-19, MESITA-7476: no Account
   *  row at the menu's foot; place, organization and account are picked in
   *  this one box). */
  account: { label: string; href: string; face: string; active: boolean };
}) {
  const accountRow = (close?: () => void) => (
    <Link href={account.href} onClick={close} aria-current={account.active ? "page" : undefined} className={cn(POPOVER_ROW, account.active && "font-bold")}>
      <span className="bg-(--rail-pill) flex size-7 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-bold">{account.face}</span>
      {account.label}
    </Link>
  );
  const { open, box, toggle, close } = usePopover(pathname);
  if (!s.hasPlace) {
    // No place, so no list: the box, then Account as a plain row under it.
    return (
      <div className="flex flex-col gap-1">
      <Link href={s.href} aria-current={s.active ? "page" : undefined} className={cn(ROW, s.active ? "bg-muted" : "hover:bg-muted/60")}>
        <span className="bg-(--rail-pill) text-foreground flex size-6 shrink-0 items-center justify-center rounded-full">
          <PlusIcon size={14} weight="bold" aria-hidden />
        </span>
        <span className="text-foreground min-w-0 flex-1 truncate text-base font-bold">{s.name}</span>
      </Link>
      {accountRow()}
      </div>
    );
  }
  const sub = s.organization ?? s.role;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={word("profile.label.switchPlace2", { name: s.name })}
        className={cn(ROW, open || s.active ? "bg-muted" : "hover:bg-muted/60")}
      >
        <Photo src={s.photo} size="size-6" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-foreground truncate text-base leading-tight font-bold">{s.name}</span>
          {sub ? <span className="text-muted-foreground truncate text-xs">{sub}</span> : null}
        </span>
        {organization?.badge ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
        <CaretUpIcon size={16} weight="bold" className="text-muted-foreground shrink-0" aria-hidden />
      </button>
      {open ? (
        <div className={cn(POPOVER, "bottom-full mb-1 max-h-[70dvh] overflow-y-auto overscroll-contain")}>
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.name ?? word("common.label.places")} className="flex flex-col">
              {g.name ? (
                <p className="text-muted-foreground flex items-baseline gap-2 px-3 pt-2 pb-1 text-xs">
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  {g.tag ? <span className="shrink-0">{g.tag}</span> : null}
                </p>
              ) : null}
              {g.places.map((p) => (
                <Link key={p.id} href={p.href} onClick={close} aria-current={p.current ? "true" : undefined} className={cn(POPOVER_ROW, p.current && "font-bold")}>
                  <Photo src={p.photo} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.current ? <CheckIcon size={16} weight="bold" className="shrink-0" aria-hidden /> : null}
                </Link>
              ))}
            </div>
          ))}
          <div className="border-border mt-2 flex flex-col border-t pt-2">
            <Link href={addHref} onClick={close} className={POPOVER_ROW}>
              <span className="flex size-7 shrink-0 items-center justify-center">
                <PlusIcon size={18} aria-hidden />
              </span>
              {word("tabs.label.addAPlace")}
            </Link>
            {organization ? (
              <Link href={organization.href} onClick={close} className={POPOVER_ROW}>
                <span className="flex size-7 shrink-0 items-center justify-center">
                  <BuildingsIcon size={18} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate">{organization.label}</span>
                {organization.badge ? <span className="text-(--rail-link) shrink-0 text-[0.8125rem] font-medium">{organization.badge}</span> : null}
              </Link>
            ) : null}
            {allHref ? (
              <Link href={allHref} onClick={close} className={POPOVER_ROW}>
                <span className="flex size-7 shrink-0 items-center justify-center">
                  <StorefrontIcon size={18} aria-hidden />
                </span>
                {word("common.label.places")}
              </Link>
            ) : null}
            {accountRow(close)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
