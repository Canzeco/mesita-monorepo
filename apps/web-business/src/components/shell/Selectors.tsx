"use client";

import Link from "next/link";
import { BuildingsIcon, CaretDownIcon, CheckIcon, MagnifyingGlassIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { Choice, PlaceGroup, Switcher } from "./shell-menu";
import { usePopover } from "./use-popover";
import { word } from "@/i18n/word";

// Two white capsules on the menu's pale ground, the organization, then its
// place, each opening its own list under it (Pato, 2026-12-20, MESITA-7500:
// "do it like expo"; one box at the foot before, MESITA-7498).
const CAPSULE = "border-border bg-(--rail-card) text-foreground flex h-12 w-full items-center gap-3 rounded-full border pr-4 pl-2.5 text-left text-[0.9375rem] font-medium shadow-xs transition-colors hover:bg-(--rail-pill)";
const ITEM = "text-foreground flex h-12 shrink-0 items-center gap-3 rounded-full pr-4 pl-2 text-[0.9375rem] transition-colors hover:bg-(--rail-pill) focus-visible:-outline-offset-2";
const MARK = "flex size-7 shrink-0 items-center justify-center rounded-full";

function Photo({ src }: { src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="size-7 shrink-0 rounded-full object-cover" />
  ) : (
    <span className={cn(MARK, "bg-(--rail-pill)")}>
      <StorefrontIcon size={14} aria-hidden />
    </span>
  );
}

const organizationMark = (
  <span className={cn(MARK, "bg-foreground text-background")}>
    <BuildingsIcon size={14} aria-hidden />
  </span>
);

/** A capsule that opens a list under it, over the pages. */
function Selector({ pathname, label, mark, name, note, children }: { pathname: string; label: string; mark: React.ReactNode; name: string; note?: React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const { open, box, toggle, close } = usePopover(pathname);
  return (
    <div ref={box} className={cn("relative", open && "z-20")}>
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={label} className={CAPSULE}>
        {mark}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {note}
        <CaretDownIcon size={16} weight="bold" className={cn("text-muted-foreground shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div className="border-border bg-(--rail-card) absolute inset-x-0 top-full mt-2 flex max-h-[calc(100dvh_-_14rem)] flex-col gap-1 overflow-y-auto overscroll-contain rounded-[1.75rem] border p-2 shadow-xl">{children(close)}</div>
      ) : null}
    </div>
  );
}

/** One choice of a list: a tick and a soft grey capsule on the open one. */
function Item({ c, mark, close }: { c: Choice; mark: React.ReactNode; close: () => void }) {
  return (
    <Link href={c.href} onClick={close} aria-current={c.current ? "true" : undefined} className={cn(ITEM, c.current && "bg-(--rail-pill) font-medium")}>
      {mark}
      <span className="min-w-0 flex-1 truncate">{c.name}</span>
      {c.note ? <span className={cn("shrink-0 text-[0.8125rem]", c.news ? "text-(--rail-link) font-medium" : "text-muted-foreground")}>{c.note}</span> : null}
      {c.current ? <CheckIcon size={16} weight="bold" className="shrink-0" aria-hidden /> : null}
    </Link>
  );
}

/** Which organization you are in. A pick opens its page, and the place
 *  capsule under it follows. A dot while someone offers you a place. */
export function OrganizationSelector({ pathname, choices, name }: { pathname: string; choices: Choice[]; name: string }) {
  return (
    <Selector
      pathname={pathname}
      label={`${word("organization.label.organization")}: ${name}`}
      mark={organizationMark}
      name={name}
      note={choices.some((c) => c.news) ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
    >
      {(close) => choices.map((c) => <Item key={c.id} c={c} mark={organizationMark} close={close} />)}
    </Selector>
  );
}

/** Which place the pages belong to. The list ends in Explore places, which
 *  finds, claims and adds one (MESITA-7498). With no place it is one link. */
export function PlaceSelector({ s, pathname, groups, exploreHref }: { s: Switcher; pathname: string; groups: PlaceGroup[]; exploreHref: string }) {
  if (!s.hasPlace) {
    return (
      <Link href={s.href} aria-current={s.active ? "page" : undefined} className={CAPSULE}>
        <span className={cn(MARK, "bg-(--rail-pill)")}>
          {s.href === exploreHref ? <StorefrontIcon size={14} aria-hidden /> : <PlusIcon size={14} weight="bold" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1 truncate">{s.name}</span>
      </Link>
    );
  }
  return (
    <Selector
      pathname={pathname}
      label={word("profile.label.switchPlace2", { name: s.name })}
      mark={<Photo src={s.photo} />}
      name={s.name}
      note={s.role ? <span className="text-muted-foreground shrink-0 text-xs font-normal">{s.role}</span> : null}
    >
      {(close) => (
        <>
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.name ?? word("common.label.places")} className="flex shrink-0 flex-col gap-1">
              {g.name && groups.length > 1 ? <p className="text-muted-foreground truncate px-3 pt-2 text-xs">{g.name}</p> : null}
              {g.places.map((p) => (
                <Item key={p.id} c={p} mark={<Photo src={p.photo} />} close={close} />
              ))}
            </div>
          ))}
          <Link href={exploreHref} onClick={close} className={ITEM}>
            <span className={MARK}>
              <MagnifyingGlassIcon size={20} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate">{word("places.label.explorePlaces")}</span>
          </Link>
        </>
      )}
    </Selector>
  );
}
