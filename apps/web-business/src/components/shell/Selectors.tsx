import Link from "next/link";
import { CaretRightIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { Switcher } from "./shell-menu";
import { word } from "@/i18n/word";

// Two boxes: on top of the menu the place in use, and at the foot your
// account (MESITA-7545; no organization since MESITA-7554). Neither drops a
// list: each opens the page where you choose ("i don't want dropmenu there,
// just open page and there you select").
//
// Both are ONE component, `MenuBox`, so they cannot drift (Pato, 2026-12-22,
// MESITA-7671: "the account box must be the same size as the place box…
// it looks like Frankenstein"; 2026-12-20, MESITA-7548: "standarzie sizes in
// the sidebar menu. its super important"). A box is a menu row with a border:
// 48px tall, 17px words (the system's body), a 28px mark centred on the
// icons' 24px column, a 16px chevron on the rows' right edge, one corner
// (`radius-lg`) and one ground. The account is that one row and nothing under
// it; only a place that is not yours adds a second row, your role there.
const BOX = "border-border bg-(--rail-card) hover:bg-(--rail-pill) text-ds-on-dark flex shrink-0 flex-col rounded-ds-lg border text-ds-body transition-colors";
/** A row inside a box: a menu row less the box's 1px border, so marks sit under the icons. */
const LINE = "flex h-12 items-center gap-ds-md px-[calc(0.75rem_-_1px)]";
const MARK = "-mx-0.5 flex size-7 shrink-0 items-center justify-center";

function MenuBox({
  href,
  label,
  active,
  mark,
  name,
  news = false,
  under = null,
}: {
  href: string;
  label: string;
  active: boolean;
  /** The 28px mark: pass `MARK` plus its own shape and ground. */
  mark: React.ReactNode;
  name: string;
  /** A dot before the chevron: something waits on the page. */
  news?: boolean;
  /** A second row under a hairline. */
  under?: string | null;
}) {
  return (
    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className={cn(BOX, active && "bg-(--rail-pill)")}>
      <span className={LINE}>
        {mark}
        <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
        {news ? <span className="bg-ds-tint size-2 shrink-0 rounded-ds-full" aria-hidden /> : null}
        <CaretRightIcon size={16} weight="bold" className="text-ds-on-dark-muted shrink-0" aria-hidden />
      </span>
      {under ? (
        <span className={cn(LINE, "border-border border-t")}>
          <span className="w-6 shrink-0" />
          <span className="text-ds-on-dark-muted min-w-0 flex-1 truncate">{under}</span>
        </span>
      ) : null}
    </Link>
  );
}

/** The place in use by its photo and name, then, on a place that is not
 *  yours, your role under a hairline. It opens Places. A dot while someone
 *  offers you a place. */
export function PlaceSelector({
  s,
  add,
  news,
}: {
  s: Switcher;
  /** No place yet: the row adds the first. */
  add: boolean;
  news: string | null;
}) {
  const under = s.role;
  return (
    <MenuBox
      href={s.href}
      label={`${s.hasPlace ? word("profile.label.switchPlace2", { name: s.name }) : s.name}${under ? `, ${under}` : ""}${news ? `, ${news}` : ""}`}
      active={s.active}
      mark={
        s.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.photo} alt="" className={cn(MARK, "rounded-ds-sm object-cover")} />
        ) : (
          <span className={cn(MARK, "bg-(--rail-pill) rounded-ds-sm")}>{add ? <PlusIcon size={14} weight="bold" aria-hidden /> : <StorefrontIcon size={14} aria-hidden />}</span>
        )
      }
      name={s.name}
      news={!!news}
      under={under}
    />
  );
}

/** You, by your photo, else your initials (MESITA-7562), and your name: one
 *  row, nothing under it (MESITA-7671). Opens Account. */
export function AccountSelector({ href, active, name, face, photo = null }: { href: string; active: boolean; name: string; face: string; photo?: string | null }) {
  return (
    <MenuBox
      href={href}
      label={`${word("common.label.account")}: ${name}`}
      active={active}
      mark={
        photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className={cn(MARK, "rounded-ds-full object-cover")} />
        ) : (
          <span className={cn(MARK, "bg-ds-pink-950 text-ds-pink-200 rounded-ds-full text-ds-caption-1 font-semibold")} aria-hidden>
            {face}
          </span>
        )
      }
      name={name}
    />
  );
}
