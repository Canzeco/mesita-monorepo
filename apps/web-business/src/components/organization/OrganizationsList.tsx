"use client";

import Link from "next/link";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { PlainCard, ROW_LINE } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import { OrganizationMark } from "./OrganizationMark";
import { organizationHref } from "@/lib/routes";
import { ROLE_LABEL, ROLE_ORDER, roleLabel, type SeatRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

/** Where you work (MESITA-7545; a list on top of the Organizations page
 *  before, MESITA-7533): the organizations you are in, on the Organization
 *  pill, drawn only when there is more than one. One row each, by its logo or
 *  initials, saying Yours or your role there and how many places you reach,
 *  ending in In use or Switch. A row opens that organization's page, and the
 *  menu follows. Offer: someone offered you a place, waiting on your own. */
export function OrganizationsList({ organizations, places, current }: { organizations: MyOrganization[]; places: MyPlace[]; current: string }) {
  const t = useT();
  const mine = places.filter((p) => p.state === "owner");
  const role = (o: MyOrganization): SeatRole =>
    o.owner ? "owner" : (mine.filter((p) => p.organization_id === o.id).map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer");
  const rows = organizations.map((o) => ({ ...o, role: role(o), held: mine.filter((p) => p.organization_id === o.id).length })).sort((x, y) => ROLE_ORDER[x.role] - ROLE_ORDER[y.role]);
  return (
    <PlainCard outside big title={t("organization.whereYouWork")} sub={t("organization.whereYouWorkSub")}>
      <ul className="divide-hairline divide-y">
        {rows.map((o) => (
          <li key={o.id} className={cn(ROW_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 flex-nowrap transition-colors")}>
            <OrganizationMark name={o.name} logo={o.logo} className="bg-foreground text-paper size-10 text-sm" />
            <span className="min-w-0 flex-1">
            <Link
              href={organizationHref(o.id)}
              aria-current={o.id === current ? "true" : undefined}
              className={cn("block text-[0.9375rem] break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", o.id === current ? "font-bold" : "font-semibold")}
            >
              {o.name}
            </Link>
              <span className={cn("block", o.owner && o.offered ? "text-secondary font-semibold" : "text-muted-foreground")}>
                {o.owner && o.offered ? t("organization.label.offer") : `${o.owner ? t("tabs.label.yours") : (roleLabel(o.role) ?? ROLE_LABEL.viewer)} · ${t("account.places", { count: o.held })}`}
              </span>
            </span>
            {/* Not a button: the row's link opens that organization, which is the switch. */}
            <span className={cn("inline-flex h-9 w-28 shrink-0 items-center justify-center gap-1.5 rounded-full border text-sm font-semibold", o.id === current ? "bg-foreground text-background border-transparent" : "border-border bg-card")}>
              {o.id === current ? <CheckIcon size={14} weight="bold" aria-hidden /> : null}
              {t(o.id === current ? "places.label.inUse" : "places.label.switch")}
            </span>
          </li>
        ))}
      </ul>
    </PlainCard>
  );
}
