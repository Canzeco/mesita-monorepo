"use client";

// Your places, on Places under the search (MESITA-7533, Pato 2026-12-20:
// "places must have search and add and all that"): the places of the
// organization the menu names, a row each that opens the place, with a tick
// on the open one, and Move and Remove for its owner. It was an ink Working on
// card over rows with Select and Open (MESITA-6642); the menu's capsule names
// the open place now, so nothing here says it twice.
//
// Then Your requests: every claim and every ask to join with no seat yet.
// MESITA-5769: each has a next action. A claim Mesita is checking says what
// Mesita does and when, and View opens it (/claim/<id> shows the waiting
// panel); one that ended or was refused says why, with Claim again.

import Link from "next/link";
import { OrganizationPlacesCard } from "@/components/organization/OrganizationPlacesCard";
import { PlaceFace, PlainCard, ROW_LINE, ROW_PILL, RowCount } from "@/components/place-manage/SettingsRows";
import type { MyOrganization, MyPlace, MyPlaceState } from "@/lib/api/identity";
import type { OrganizationPlace } from "@/lib/api/organization";
import { useT } from "@/i18n/useT";
import { useTrustedShellPlace } from "@/lib/shell-place";
import { claimHref } from "@/lib/routes";
import { roleLabel } from "@/lib/roles";

const STATE_KEY: Record<MyPlaceState, string> = {
  owner: "places.stateOwner",
  pending: "places.statePending",
  expired: "places.stateExpired",
  rejected: "places.stateRejected",
};

export function PlacesBoard({
  places,
  isSuperAdmin,
  organizations,
  ownPlaces,
}: {
  places: MyPlace[];
  isSuperAdmin: boolean;
  organizations: MyOrganization[];
  /** Your own organization's places with what Move and Remove need; null:
   *  that read failed, so the rows open and change nothing. */
  ownPlaces: OrganizationPlace[] | null;
}) {
  const t = useT();
  const run = places.filter((p) => p.state === "owner");
  const asked = places.filter((p) => p.state !== "owner");
  // The menu's own choice: your pick while you still run it, else the first
  // place you run. A place Mesita staff opened and do not run is in none.
  const picked = useTrustedShellPlace(isSuperAdmin, run.map((p) => p.place_id));
  const open = run.find((p) => p.place_id === picked?.id) ?? (picked ? null : (run[0] ?? null));
  const organization = organizations.find((o) => o.id === open?.organization_id) ?? null;
  const shown = organization ? run.filter((p) => p.organization_id === organization.id) : run;
  const own = organization?.owner && ownPlaces ? ownPlaces : null;
  const line = (id: string) => {
    const role = run.find((p) => p.place_id === id)?.role;
    return role && role !== "owner" ? roleLabel(role) : t("places.stateOwner");
  };

  return (
    <>
      {run.length > 0 ? (
        <OrganizationPlacesCard
          organizationId={own ? organization?.id : null}
          title={organization ? `${t("claim.label.yourPlaces")} · ${organization.name}` : t("claim.label.yourPlaces")}
          places={own ?? shown.map((p) => ({ place_id: p.place_id, name: p.name, photo: p.photo }))}
          openId={open?.place_id ?? null}
          lineOf={line}
          canRemove={own !== null}
          canMove={own !== null}
        />
      ) : null}
      {asked.length > 0 ? (
        <PlainCard outside title={t("credit.table.title")} right={<RowCount n={asked.length} />}>
          <ul className="divide-hairline divide-y">
            {asked.map((p) => (
              <li key={p.place_id} className={ROW_LINE}>
                <PlaceFace photo={p.photo} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="text-[0.9375rem] font-semibold break-words">{p.name ?? t("places.unnamed")}</p>
                  <p className="text-muted-foreground">
                    {p.join ? t(`places.join_${p.join.status}`, { name: p.join.organization ?? t("places.joinOwner") }) : t(STATE_KEY[p.state])}
                  </p>
                  {p.state === "rejected" && p.decision_note ? <p className="text-muted-foreground">{t("places.rejectedNote", { note: p.decision_note })}</p> : null}
                </div>
                <Link href={claimHref(p.place_id)} className={ROW_PILL}>
                  {t(p.state === "pending" || p.join?.status === "declined" ? "claim.label.view" : "claim.label.claimAgain")}
                </Link>
              </li>
            ))}
          </ul>
        </PlainCard>
      ) : null}
    </>
  );
}
