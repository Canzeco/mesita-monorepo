"use client";

// The organization's places, on the Places pill of its page (MESITA-7545; a
// page of its own before, MESITA-7544): a row each that opens the place and
// ends in In use or Switch, with Move and Remove for its owner. Add a place
// is the page's one button, in its header.
//
// Then Your requests: every claim and every ask to join with no seat yet.
// MESITA-5769: each has a next action. A claim Mesita is checking says what
// Mesita does and when, and View opens it (/claim/<id> shows the waiting
// panel); one that ended or was refused says why, with Claim again.

import Link from "next/link";
import { OrganizationPlacesCard } from "@/components/organization/OrganizationPlacesCard";
import { PlaceFace, PlainCard, ROW_LINE, ROW_PILL } from "@/components/place-manage/SettingsRows";
import type { MyPlace, MyPlaceState } from "@/lib/api/identity";
import type { OrganizationPlace } from "@/lib/api/organization";
import { useT } from "@/i18n/useT";
import { useTrustedShellPlace } from "@/lib/shell-place";
import { claimHref } from "@/lib/routes";

const STATE_KEY: Record<MyPlaceState, string> = {
  owner: "places.stateOwner",
  pending: "places.statePending",
  expired: "places.stateExpired",
  rejected: "places.stateRejected",
};

export function PlacesBoard({
  organizationId,
  places,
  roles,
  asked,
  isSuperAdmin,
  canRemove,
  canMove,
  hideEmpty,
  yours,
}: {
  organizationId: string;
  places: OrganizationPlace[];
  roles: Record<string, string>;
  asked: MyPlace[];
  isSuperAdmin: boolean;
  canRemove: boolean;
  canMove: boolean;
  /** No place yet and the search is open: no empty list under it. */
  hideEmpty: boolean;
  /** Your own organization: the list is titled Your places, else Places. */
  yours: boolean;
}) {
  const t = useT();
  // The menu's own choice: your pick while it is one of these, else the first.
  const picked = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.place_id));
  const open = places.find((p) => p.place_id === picked?.id) ?? places[0] ?? null;
  // Every one still waits on Mesita or an owner; else some ended, and the old title stays.
  const waiting = asked.every((p) => p.state === "pending" && (!p.join || p.join.status === "waiting"));

  return (
    <>
      {places.length > 0 || !hideEmpty ? (
        <OrganizationPlacesCard
          organizationId={organizationId}
          title={t(yours ? "claim.label.yourPlaces" : "common.label.places")}
          sub={t("places.yourPlacesSub")}
          pill
          places={places}
          openId={open?.place_id ?? null}
          lineOf={(id) => roles[id] || t("places.stateOwner")}
          canRemove={canRemove}
          canMove={canMove}
        />
      ) : null}
      {asked.length > 0 ? (
        <PlainCard outside big title={waiting ? t("places.waitingTitle") : t("credit.table.title")} sub={waiting ? t("places.waitingSub") : undefined}>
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
