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
// One size for everything in the menu (Pato, 2026-12-20, MESITA-7548:
// "standarzie sizes in the sidebar menu. its super important"): every line of
// a box is a menu row, 48px tall with 17px words (MESITA-7559; 44 and 15
// before), its mark is 28px over the icons' 24px column, and both boxes have
// one corner and one border. So the
// top box is one or two rows and the foot box exactly two.
const BOX = "border-border bg-(--rail-card) hover:bg-(--rail-pill) text-ds-on-dark flex shrink-0 flex-col rounded-ds-lg border text-ds-body transition-colors";
/** A row inside a box: a menu row less the box's 1px border, so marks sit under the icons. */
const LINE = "flex h-12 items-center gap-ds-md px-[calc(0.75rem_-_1px)]";
const MARK = "-mx-0.5 flex size-7 shrink-0 items-center justify-center";
const CARET = <CaretRightIcon size={16} weight="bold" className="text-ds-on-dark-muted shrink-0" aria-hidden />;

/** One button: the place in use by its photo and name, then, on a place that
 *  is not yours, your role under a hairline. It opens Places. A dot while
 *  someone offers you a place. */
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
    <Link
      href={s.href}
      aria-label={`${s.hasPlace ? word("profile.label.switchPlace2", { name: s.name }) : s.name}${under ? `, ${under}` : ""}${news ? `, ${news}` : ""}`}
      aria-current={s.active ? "page" : undefined}
      className={cn(BOX, s.active && "bg-(--rail-pill)")}
    >
      <span className={LINE}>
        {s.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.photo} alt="" className={cn(MARK, "rounded-ds-sm object-cover")} />
        ) : (
          <span className={cn(MARK, "bg-(--rail-pill) rounded-ds-sm")}>{add ? <PlusIcon size={14} weight="bold" aria-hidden /> : <StorefrontIcon size={14} aria-hidden />}</span>
        )}
        <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
        {news ? <span className="bg-ds-tint size-2 shrink-0 rounded-ds-full" aria-hidden /> : null}
        {CARET}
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

/** You, by your photo, else your initials (MESITA-7562), over one line of
 *  what Account holds (MESITA-7660): opens Account. */
export function AccountSelector({ href, active, name, face, photo = null }: { href: string; active: boolean; name: string; face: string; photo?: string | null }) {
  return (
    <Link href={href} aria-label={`${word("common.label.account")}: ${name}`} aria-current={active ? "page" : undefined} className={cn(BOX, active && "bg-(--rail-pill)")}>
      <span className={LINE}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className={cn(MARK, "rounded-ds-full object-cover")} />
        ) : (
          <span className={cn(MARK, "bg-ds-pink-950 text-ds-pink-200 rounded-ds-full text-ds-caption-2 font-bold")} aria-hidden>
            {face}
          </span>
        )}
        <span className={cn("min-w-0 flex-1 truncate", active && "font-semibold")}>{name}</span>
        {CARET}
      </span>
      {/* What the page holds (MESITA-7660): the person's own settings. */}
      <span className={cn(LINE, "border-border border-t")}>
        <span className="w-6 shrink-0" />
        <span className="text-ds-on-dark-muted min-w-0 flex-1 truncate">{word("tabs.label.accountLine")}</span>
      </span>
    </Link>
  );
}
