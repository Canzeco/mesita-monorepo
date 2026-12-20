"use client";

import Link from "next/link";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { PlainCard, ROW_LINE, RowCount } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import { initialsOf } from "@/lib/initials";
import { organizationHref } from "@/lib/routes";
import { ROLE_LABEL, ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

/** The organizations you are in, to choose from (Pato, 2026-12-20,
 *  MESITA-7500: "i don't want dropmenu there, just open page and there you
 *  select"). One row each, by its initials (MESITA-7453), saying Yours or your
 *  role there and how many places you reach; a tick on the
 *  one whose page this is. A row opens that organization's page, and the menu follows.
 *  Offer: someone offered you a place, waiting on your own page. */
export function OrganizationsList({ organizations, places, current }: { organizations: MyOrganization[]; places: MyPlace[]; current: string }) {
  const t = useT();
  const mine = places.filter((p) => p.state === "owner");
  const role = (o: MyOrganization): SeatRole =>
    o.owner ? "owner" : (mine.filter((p) => p.organization_id === o.id).map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer");
  const rows = organizations.map((o) => ({ ...o, role: role(o), held: mine.filter((p) => p.organization_id === o.id).length })).sort((x, y) => ROLE_ORDER[x.role] - ROLE_ORDER[y.role]);
  return (
    <PlainCard outside title={t("account.organizationsTitle")} right={<RowCount n={rows.length} />}>
      <ul className="divide-hairline divide-y">
        {rows.map((o) => (
          <li key={o.id} className={cn(ROW_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 flex-nowrap transition-colors")}>
            <span aria-hidden className="bg-foreground text-paper grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
              {initialsOf(o.name, null)}
            </span>
            <span className="min-w-0 flex-1">
            <Link
              href={organizationHref(o.id)}
              aria-current={o.id === current ? "true" : undefined}
              className={cn("block text-[0.9375rem] break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", o.id === current ? "font-bold" : "font-semibold")}
            >
              {o.name}
            </Link>
              <span className="text-muted-foreground block">{t("account.places", { count: o.held })}</span>
            </span>
            <span className={cn("shrink-0", o.owner && o.offered ? "text-secondary font-semibold" : "text-muted-foreground")}>
              {o.owner && o.offered ? t("organization.label.offer") : o.owner ? t("tabs.label.yours") : (roleLabel(o.role) ?? ROLE_LABEL.viewer)}
            </span>
            <span className="flex w-5 shrink-0 justify-center">{o.id === current ? <CheckIcon size={18} weight="bold" aria-hidden /> : null}</span>
          </li>
        ))}
      </ul>
    </PlainCard>
  );
}
