import Link from "next/link";
import { BuildingsIcon, CaretRightIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { RAIL_ROW } from "./RailRow";
import type { Switcher } from "./shell-menu";
import { word } from "@/i18n/word";
import { OrganizationMark } from "@/components/organization/OrganizationMark";

// Three capsules: on top of the menu the organization, then its place, and at
// the foot your account (MESITA-7535, Pato: "in a box kinda like org and
// place"; 2026-12-20, MESITA-7500: "do it like expo"). Neither drops a list: each
// opens the page where you choose ("i don't want dropmenu there, just open
// page and there you select"). They are menu rows in a capsule: the same
// height, words and icon column as every other row.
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

/** The organization, by its logo, else its initials (MESITA-7537; a
 *  plain mark where none is named). It opens
 *  the list of yours; a dot while someone offers you a place. */
export function OrganizationSelector({ href, active, organization, news }: { href: string; active: boolean; organization: { name: string; logo?: string | null } | null; news: string | null }) {
  const name = organization?.name ?? word("organization.label.organization");
  return (
    <Selector
      href={href}
      active={active}
      label={`${word("organization.label.organization")}: ${name}${news ? `, ${news}` : ""}`}
      mark={
        <OrganizationMark name={organization?.name ?? null} logo={organization?.logo} className="bg-foreground text-background -mx-0.5 size-6 text-[0.625rem]">
          <BuildingsIcon size={12} aria-hidden />
        </OrganizationMark>
      }
      name={name}
      note={news ? <span className="bg-(--rail-link) size-2 shrink-0 rounded-full" aria-hidden /> : null}
    />
  );
}

/** The open place, by its photo. It opens the page that lists, finds, claims
 *  and adds places. */
export function PlaceSelector({ s, add }: { s: Switcher; /** No place yet: the row adds the first. */ add: boolean }) {
  return (
    <Selector
      href={s.href}
      active={s.active}
      label={s.hasPlace ? word("profile.label.switchPlace2", { name: s.name }) : s.name}
      mark={
        s.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.photo} alt="" className="-mx-0.5 size-6 shrink-0 rounded-full object-cover" />
        ) : (
          <span className={cn(MARK, "bg-(--rail-pill)")}>{add ? <PlusIcon size={12} weight="bold" aria-hidden /> : <StorefrontIcon size={12} aria-hidden />}</span>
        )
      }
      name={s.name}
      note={s.role ? <span className="text-muted-foreground shrink-0 text-xs font-normal">{s.role}</span> : null}
    />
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
