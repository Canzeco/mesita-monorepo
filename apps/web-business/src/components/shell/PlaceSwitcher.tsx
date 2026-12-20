"use client";

import Link from "next/link";
import { BuildingsIcon, CaretUpDownIcon, CheckIcon, MagnifyingGlassIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { PlaceGroup, Switcher } from "./shell-menu";
import { usePopover } from "./use-popover";
import { word } from "@/i18n/word";

function Photo({ src }: { src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="size-7 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="bg-(--rail-pill) text-foreground flex size-7 shrink-0 items-center justify-center rounded-full">
      <StorefrontIcon size={14} aria-hidden />
    </span>
  );
}

// One box with a hairline (MESITA-7497), its rows 48px with a 28px round mark
// (Pato, 2026-12-19, MESITA-7498: "photo | place name, photo | org name, photo
// | account name").
const BOX = "border-border rounded-2xl border";
const ROW = "text-foreground flex h-12 w-full shrink-0 items-center gap-3 rounded-xl px-2 text-left text-[0.9375rem] transition-colors focus-visible:-outline-offset-2";
const rowBg = (on: boolean) => (on ? "bg-muted" : "hover:bg-muted/60");
const MARK = "flex size-7 shrink-0 items-center justify-center rounded-full";

/** The box at the menu's foot (MESITA-7493, MESITA-7498): three rows, the open
 *  place, its organization and you, each by its round mark and its name. The
 *  organization and you are links to their pages. The place opens the list of
 *  every place you run, a tick on the open one, then Explore places, where you
 *  switch, find, claim or add one; the box itself grows upward to hold it, so
 *  no second box floats over it. With no place the first row is one link: add
 *  your first, or for Mesita staff, choose one. */
export function PlaceSwitcher({
  s,
  pathname,
  groups,
  exploreHref,
  organization,
  account,
}: {
  s: Switcher;
  pathname: string;
  groups: PlaceGroup[];
  exploreHref: string;
  /** Null: no organization to open and none to name. `badge`: it is offered to you. */
  organization: { label: string; href: string; badge: string | null; active: boolean } | null;
  account: { label: string; href: string; face: string; active: boolean };
}) {
  const { open, box, toggle, close } = usePopover(pathname);
  const accountRow = (
    <Link href={account.href} onClick={close} aria-current={account.active ? "page" : undefined} className={cn(ROW, rowBg(account.active))}>
      <span className={cn(MARK, "bg-(--rail-pill) text-[0.6875rem] font-bold")}>{account.face}</span>
      <span className="min-w-0 flex-1 truncate">{account.label}</span>
    </Link>
  );
  if (!s.hasPlace) {
    return (
      <div className={cn(BOX, "flex flex-col overflow-hidden p-1")}>
        <Link href={s.href} aria-current={s.active ? "page" : undefined} className={cn(ROW, rowBg(s.active))}>
          <span className={cn(MARK, "bg-(--rail-pill)")}>
            <PlusIcon size={14} weight="bold" aria-hidden />
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
        </Link>
        {accountRow}
      </div>
    );
  }
  return (
    // As tall as the closed box, which is pinned to the foot and grows over the pages.
    <div ref={box} className={cn("relative", organization ? "h-[9.625rem]" : "h-[6.625rem]")}>
      <div className={cn(BOX, "bg-(--rail-card) absolute inset-x-0 bottom-0 z-10 flex flex-col overflow-hidden p-1 transition-shadow", open && "shadow-xl")}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={word("profile.label.switchPlace2", { name: s.name })}
          className={cn(ROW, rowBg(s.active && !open))}
        >
          <Photo src={s.photo} />
          <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
          {!organization && s.role ? <span className="text-muted-foreground shrink-0 text-xs">{s.role}</span> : null}
          <CaretUpDownIcon size={16} weight="bold" className="text-muted-foreground shrink-0" aria-hidden />
        </button>
        {/* Drawn over the place's row, after it in the Tab order. */}
        {open ? (
          <div className="border-border order-first -mx-1 mb-1 flex max-h-[calc(100dvh_-_16rem)] flex-col overflow-y-auto overscroll-contain border-b px-1 pb-1">
            {groups.map((g) => (
              <div key={g.key} role="group" aria-label={g.name ?? word("common.label.places")} className="flex shrink-0 flex-col">
                {g.name && groups.length > 1 ? (
                  <p className="text-muted-foreground flex items-baseline gap-2 px-2 pt-2 pb-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">{g.name}</span>
                    {g.tag ? <span className="shrink-0">{g.tag}</span> : null}
                  </p>
                ) : null}
                {g.places.map((p) => (
                  <Link key={p.id} href={p.href} onClick={close} aria-current={p.current ? "true" : undefined} className={cn(ROW, rowBg(false), p.current && "font-semibold")}>
                    <Photo src={p.photo} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {p.current ? <CheckIcon size={16} weight="bold" className="shrink-0" aria-hidden /> : null}
                  </Link>
                ))}
              </div>
            ))}
            {/* One way out of the list (Pato, MESITA-7498: "maybe just explore
                places, not add place"): the page both finds and adds. */}
            <Link href={exploreHref} onClick={close} className={cn(ROW, rowBg(false))}>
              <span className={MARK}>
                <MagnifyingGlassIcon size={20} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate">{word("places.label.explorePlaces")}</span>
            </Link>
          </div>
        ) : null}
        {organization ? (
          <Link href={organization.href} onClick={close} aria-current={organization.active ? "page" : undefined} aria-label={`${word("organization.label.organization")}: ${organization.label}`} className={cn(ROW, rowBg(organization.active))}>
            <span className={cn(MARK, "bg-foreground text-background")}>
              <BuildingsIcon size={14} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate">{organization.label}</span>
            {organization.badge ? <span className="text-(--rail-link) shrink-0 text-[0.8125rem] font-medium">{organization.badge}</span> : null}
          </Link>
        ) : null}
        {accountRow}
      </div>
    </div>
  );
}
