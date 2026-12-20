import Link from "next/link";
import { CaretRightIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { RAIL_ROW } from "./RailRow";
import type { Switcher } from "./shell-menu";
import { word } from "@/i18n/word";

// Two capsules: on top of the menu the place in use over its organization's
// name, and at the foot your account (MESITA-7545, Pato 2026-12-20: "merge
// organization and places into one button, and the same page"; the
// organization had a capsule of its own before, MESITA-7500). Neither drops a
// list: each opens the page where you choose ("i don't want dropmenu there,
// just open page and there you select").
const CAPSULE = cn(RAIL_ROW, "border-border bg-(--rail-card) rounded-full border hover:bg-(--rail-pill)");
const MARK = "-mx-0.5 flex size-6 shrink-0 items-center justify-center rounded-full";

function Selector({ href, active, label, mark, name, note }: { href: string; active: boolean; label: string; mark: React.ReactNode; name: string; note?: React.ReactNode }) {
  return (
    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className={cn(CAPSULE, active && "bg-(--rail-pill) font-semibold")}>
      {mark}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {note}
      <CaretRightIcon size={14} weight="bold" className="text-muted-foreground shrink-0" aria-hidden />
    </Link>
  );
}

/** The place in use, by its photo, over one grey line: its organization's
 *  name (how many places it holds, where the two names are the same), or
 *  your role where none is named. Two lines, so it is taller than a row. It
 *  opens the organization's page: its places, its team, its name. A dot
 *  while someone offers you a place. */
export function PlaceSelector({ s, add, under, news }: { s: Switcher; /** No place yet: the row adds the first. */ add: boolean; under: string | null; news: string | null }) {
  const line = under ?? s.role;
  return (
    <Link
      href={s.href}
      aria-label={`${s.hasPlace ? word("profile.label.switchPlace2", { name: s.name }) : s.name}${news ? `, ${news}` : ""}`}
      aria-current={s.active ? "page" : undefined}
      className={cn("text-foreground border-border bg-(--rail-card) hover:bg-(--rail-pill) flex shrink-0 items-center gap-3 rounded-2xl border px-3 text-[0.9375rem] transition-colors", line ? "h-15" : "h-11 rounded-full", s.active && "bg-(--rail-pill)")}
    >
      {s.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={s.photo} alt="" className={cn("shrink-0 object-cover", line ? "size-9 rounded-[0.625rem]" : "-mx-0.5 size-6 rounded-full")} />
      ) : (
        <span className={cn("bg-(--rail-pill) flex shrink-0 items-center justify-center", line ? "size-9 rounded-[0.625rem]" : cn(MARK))}>{add ? <PlusIcon size={line ? 16 : 12} weight="bold" aria-hidden /> : <StorefrontIcon size={line ? 16 : 12} aria-hidden />}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{s.name}</span>
        {line ? <span className="text-muted-foreground block truncate text-[0.8125rem] leading-tight">{line}</span> : null}
      </span>
      {news ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
      <CaretRightIcon size={14} weight="bold" className="text-muted-foreground shrink-0" aria-hidden />
    </Link>
  );
}

/** You, by your initials, never a photo (MESITA-7453). It opens Account. */
export function AccountSelector({ href, active, name, face }: { href: string; active: boolean; name: string; face: string }) {
  return (
    <Selector
      href={href}
      active={active}
      label={`${word("common.label.account")}: ${name}`}
      mark={
        <span className={cn(MARK, "bg-(--brand-pink-100) text-(--brand-pink-deep) text-[0.625rem] font-bold")} aria-hidden>
          {face}
        </span>
      }
      name={name}
    />
  );
}
