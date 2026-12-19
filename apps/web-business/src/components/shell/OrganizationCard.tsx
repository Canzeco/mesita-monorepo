"use client";

// The organization selector, over the place selector (MESITA-7443): a small
// row with a square mark, so the place, the thing the pages below belong to,
// stays the big one. One organization: the row opens its page. Two or more: it
// opens the list of them.

import { useState } from "react";
import Link from "next/link";
import { CaretUpDownIcon } from "@phosphor-icons/react/dist/ssr";
import { photoUrl } from "@mesita/place-profile";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { initialsOf } from "@/lib/initials";
import { ORGANIZATIONS, organizationHref } from "@/lib/routes";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

export type ShellOrganization = { id: string; name: string; logo_url?: string | null; offered?: boolean };

const ROW = "flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] transition-colors hover:bg-muted/60";

function Mark({ name, logo }: { name: string; logo?: string | null }) {
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl(logo, "thumb")} alt="" className="size-7 shrink-0 rounded-lg object-cover" />;
  }
  return (
    <span aria-hidden className="bg-(--rail-pill) text-foreground grid size-7 shrink-0 place-items-center rounded-lg text-[0.625rem] font-bold">
      {initialsOf(name, null)}
    </span>
  );
}

export function OrganizationCard({
  organizations,
  current,
  active,
}: {
  organizations: readonly ShellOrganization[];
  /** Null: the place open is in none yet, so the row asks for a name. */
  current: ShellOrganization | null;
  active: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = current?.name ?? t("organization.label.nameIt");
  const inner = (
    <>
      <Mark name={current?.name ?? "+"} logo={current?.logo_url} />
      <span className={cn("min-w-0 flex-1 truncate", active && "font-semibold")}>{label}</span>
      {/* Its owner offered it to you: the page has the answer (MESITA-7447). */}
      {current?.offered ? <StatusBox label={t("organization.label.offer")} color="amber" /> : null}
    </>
  );
  if (organizations.length < 2 || !current) {
    return (
      <Link
        href={current ? organizationHref(current.id) : ORGANIZATIONS}
        aria-current={active ? "page" : undefined}
        className={cn(ROW, active && "bg-muted")}
      >
        {inner}
      </Link>
    );
  }
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={t("organization.label.switch", { name: current.name })}
        onClick={() => setOpen(!open)}
        className={cn(ROW, active && "bg-muted")}
      >
        {inner}
        <CaretUpDownIcon size={18} className="text-muted-foreground shrink-0" aria-hidden />
      </button>
      {open ? (
        <ul className="mt-1 flex flex-col gap-0.5 rounded-xl bg-(--rail-card) p-1">
          {organizations.map((o) => (
            <li key={o.id}>
              <Link
                href={organizationHref(o.id)}
                aria-current={o.id === current.id ? "true" : undefined}
                onClick={() => setOpen(false)}
                className={cn(ROW, "px-2", o.id === current.id && "font-semibold")}
              >
                <Mark name={o.name} logo={o.logo_url} />
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {o.offered ? <StatusBox label={t("organization.label.offer")} color="amber" /> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
