"use client";

import Link from "next/link";
import { BuildingsIcon, CaretUpDownIcon, CheckIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { PlaceGroup, Switcher } from "./shell-menu";
import { POPOVER, POPOVER_ROW, usePopover } from "./use-popover";
import { word } from "@/i18n/word";

function Photo({ src, size = "size-7" }: { src: string | null; size?: "size-7" | "size-9" }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn(size, "shrink-0 rounded-full object-cover")} />
  ) : (
    <span className={cn(size, "bg-(--rail-pill) text-foreground flex shrink-0 items-center justify-center rounded-full")}>
      <StorefrontIcon size={14} aria-hidden />
    </span>
  );
}

// A box with a hairline (MESITA-7497, menu 1; a plain row in MESITA-7493).
const ROW = "border-border flex min-h-16 w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors";
// A part's title inside the list: Place, Organization, Account.
const HEAD = "text-muted-foreground px-3 pt-3 pb-1 text-xs";

/** The place switcher, at the menu's foot (MESITA-7493):
 *  one box, the open place by a 36px photo, its name, its organization under
 *  it and a caret. It opens, upward, one list in three parts (Pato,
 *  2026-12-19, MESITA-7497: "a selector of the place/org/account in the same
 *  box"): Place (every place you run, a tick on the open one, Add a place),
 *  Organization (the open place's) and Account (you). With no place it is one link: add your first, or for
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
      <span className="min-w-0 flex-1 truncate">{account.label}</span>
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
  // Organization · account, on one line (MESITA-7497).
  const sub = [s.organization ?? s.role, account.label].filter(Boolean).join(" · ");
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={word("profile.label.switchPlace2", { name: s.name })}
        className={cn(ROW, open || s.active ? "bg-muted" : "hover:bg-muted/60")}
      >
        <Photo src={s.photo} size="size-9" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-foreground truncate text-base leading-tight font-bold">{s.name}</span>
          {sub ? <span className="text-muted-foreground truncate text-xs">{sub}</span> : null}
        </span>
        {organization?.badge ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
        <CaretUpDownIcon size={16} weight="bold" className="text-muted-foreground shrink-0" aria-hidden />
      </button>
      {open ? (
        <div className={cn(POPOVER, "bottom-full mb-2 max-h-[70dvh] overflow-y-auto overscroll-contain")}>
          <p className={HEAD}>{word("common.label.place")}</p>
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.name ?? word("common.label.places")} className="flex flex-col">
              {g.name && groups.length > 1 ? (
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
          <Link href={addHref} onClick={close} className={cn(POPOVER_ROW, "text-muted-foreground")}>
            <span className="flex size-7 shrink-0 items-center justify-center">
              <PlusIcon size={18} aria-hidden />
            </span>
            {word("tabs.label.addAPlace")}
          </Link>
          {allHref ? (
            <Link href={allHref} onClick={close} className={cn(POPOVER_ROW, "text-muted-foreground")}>
              <span className="flex size-7 shrink-0 items-center justify-center">
                <StorefrontIcon size={18} aria-hidden />
              </span>
              {word("common.label.places")}
            </Link>
          ) : null}
          {organization ? (
            <>
              <p className={HEAD}>{organization.label}</p>
              <Link href={organization.href} onClick={close} className={POPOVER_ROW}>
                <span className="bg-foreground text-background flex size-7 shrink-0 items-center justify-center rounded-full">
                  <BuildingsIcon size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate">{s.organization ?? organization.label}</span>
                {organization.badge ? <span className="text-(--rail-link) shrink-0 text-[0.8125rem] font-medium">{organization.badge}</span> : null}
              </Link>
            </>
          ) : null}
          <p className={HEAD}>{word("common.label.account")}</p>
          {accountRow(close)}
        </div>
      ) : null}
    </div>
  );
}
