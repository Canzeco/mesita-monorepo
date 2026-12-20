"use client";

import Link from "next/link";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { ACCOUNT_LINE } from "@/components/shell/AccountCard";
import { Card } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import { initialsOf } from "@/lib/initials";
import { organizationHref } from "@/lib/routes";
import { ROLE_LABEL, ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";
import { useTrustedShellPlace } from "@/lib/shell-place";
import { cn } from "@/lib/utils";

/** The organizations you are in, to choose from (Pato, 2026-12-20,
 *  MESITA-7500: "i don't want dropmenu there, just open page and there you
 *  select"). One row each, by its initials (MESITA-7453), saying Yours or your
 *  role there; a tick on the one the menu shows, which is the open place's,
 *  else your own. A row opens that organization's page, and the menu follows.
 *  Offer: someone offered you a place, waiting on your own page. */
export function OrganizationsList({ organizations, places, isSuperAdmin }: { organizations: MyOrganization[]; places: MyPlace[]; isSuperAdmin: boolean }) {
  const t = useT();
  const mine = places.filter((p) => p.state === "owner");
  const named = useTrustedShellPlace(isSuperAdmin, mine.map((p) => p.place_id));
  const open = mine.find((p) => p.place_id === named?.id) ?? (named ? null : mine[0]);
  const current = open ? open.organization_id : named ? null : organizations.find((o) => o.owner)?.id;
  const role = (o: MyOrganization): SeatRole =>
    o.owner ? "owner" : (mine.filter((p) => p.organization_id === o.id).map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer");
  const rows = organizations.map((o) => ({ ...o, role: role(o) })).sort((x, y) => ROLE_ORDER[x.role] - ROLE_ORDER[y.role]);
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <ul className="divide-hairline divide-y">
        {rows.map((o) => (
          <li key={o.id} className={cn(ACCOUNT_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 relative transition-colors")}>
            <span aria-hidden className="bg-foreground text-paper grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
              {initialsOf(o.name, null)}
            </span>
            <Link
              href={organizationHref(o.id)}
              aria-current={o.id === current ? "true" : undefined}
              className={cn("min-w-0 flex-1 text-[0.9375rem] break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", o.id === current ? "font-bold" : "font-semibold")}
            >
              {o.name}
            </Link>
            <span className={cn("shrink-0", o.owner && o.offered ? "text-secondary font-semibold" : "text-muted-foreground")}>
              {o.owner && o.offered ? t("organization.label.offer") : o.owner ? t("tabs.label.yours") : (roleLabel(o.role) ?? ROLE_LABEL.viewer)}
            </span>
            <span className="flex w-5 shrink-0 justify-center">{o.id === current ? <CheckIcon size={18} weight="bold" aria-hidden /> : null}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
