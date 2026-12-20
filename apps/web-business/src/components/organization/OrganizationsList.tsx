"use client";

import Link from "next/link";
import { useState } from "react";
import { OrganizationMark } from "@/components/organization/OrganizationMark";
import { OrganizationNameCard } from "@/components/organization/OrganizationNameCard";
import { COL_ACTS, COL_MID, COL_STATE, Module, ROW_LINE, ROW_PILL, UseState } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";
import { organizationHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

export type OrganizationRow = { id: string; name: string; logo?: string | null; /** Owner, Editor, Mesita staff. */ you: string; places: number; /** Someone offered you a place, waiting on your own. */ offered?: boolean };

/** The Organization module (MESITA-7548; two cards on a pill before,
 *  MESITA-7545): the organizations you are in, a row each, by logo or
 *  initials: who you are there, how many of its places you reach, and In use
 *  or Switch. Most people see one row, their own: everyone has exactly one,
 *  made for them, and no way to make another (Pato, 2026-12-20: "yours is
 *  yours"); an invitation adds a row. A row opens that organization's page,
 *  and the menu follows. Edit, the module's one button, opens the open one's
 *  logo and name, for its owner and Mesita staff. */
export function OrganizationsList({ rows, current, canEdit }: { rows: OrganizationRow[]; current: string; canEdit: boolean }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const open = rows.find((o) => o.id === current);
  return (
    <Module
      title={t("organization.label.organization")}
      right={
        canEdit && open ? (
          <button type="button" onClick={() => setEditing((e) => !e)} className={ROW_PILL}>
            {t(editing ? "common.label.close" : "organization.label.edit")}
          </button>
        ) : null
      }
      open={editing && open ? <OrganizationNameCard key={open.id} id={open.id} name={open.name} logo={open.logo ?? null} canEdit /> : null}
      heads={[t("organization.label.nameHead"), t("organization.label.youAre"), t("organization.label.state")]}
    >
      <ul className="divide-hairline divide-y">
        {rows.map((o) => (
          <li key={o.id} className={cn(ROW_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 transition-colors")}>
            <OrganizationMark name={o.name} logo={o.logo} className="bg-foreground text-paper size-10 text-sm" />
            <span className="min-w-0 flex-[1_1_10rem] max-sm:basis-[calc(100%-3.5rem)]">
              <Link
                href={organizationHref(o.id)}
                aria-current={o.id === current ? "true" : undefined}
                className={cn("block text-[0.9375rem] break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", o.id === current ? "font-bold" : "font-semibold")}
              >
                {o.name}
              </Link>
              <span className={cn("block", o.offered ? "text-secondary font-semibold" : "text-muted-foreground md:hidden")}>
                {o.offered ? t("organization.label.offer") : `${o.you} · ${t("account.places", { count: o.places })}`}
              </span>
            </span>
            <span className={COL_MID}>{`${o.you} · ${t("account.places", { count: o.places })}`}</span>
            <span className={COL_STATE}>
              <UseState on={o.id === current} />
            </span>
            <span className={COL_ACTS} />
          </li>
        ))}
      </ul>
    </Module>
  );
}
