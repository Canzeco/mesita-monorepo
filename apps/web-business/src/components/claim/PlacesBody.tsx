"use client";

// The Places module of the Places page (MESITA-7548's table; MESITA-7554: no
// organization). Every place you are on, a row each, then every claim and ask
// to join with no seat yet, tagged Waiting or Ended, each with its next action
// (MESITA-5769: View opens the waiting panel, Claim again starts over).
// MESITA-7559 (Pato: "add the searchbar to add places and explore places"):
// the search is its own card on top, always open, for everyone, Mesita staff
// too; the module under it is Your places. With no place yet, three short
// steps say how it goes. A return from Checkout lands on the search, which
// finishes it.

import Link from "next/link";
import { OwnedPlacesCard } from "@/components/places/OwnedPlacesCard";
import { COL_ACTS, COL_STATE, PlaceFace, ROW_LINE, ROW_PILL } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { useT } from "@/i18n/useT";
import type { MyPlace, MyPlaceState } from "@/lib/api/identity";
import type { OwnedPlace } from "@/lib/api/my-places";
import { claimHref } from "@/lib/routes";
import { useTrustedShellPlace } from "@/lib/shell-place";
import { ClaimSearch } from "./ClaimSearch";

const STATE_KEY: Record<MyPlaceState, string> = {
  owner: "places.stateOwner",
  pending: "places.statePending",
  expired: "places.stateExpired",
  rejected: "places.stateRejected",
};

export function PlacesBody({
  places,
  owned,
  roles,
  you,
  asked,
  isSuperAdmin,
  canEnd = false,
}: {
  places: OwnedPlace[];
  /** The ids of the places that are yours. */
  owned: string[];
  /** Your role on a place you do not own, by place. */
  roles: Record<string, string>;
  /** Your role on the others: Owner, or Mesita staff. */
  you: string;
  /** Your claims and asks to join with no seat yet. */
  asked: MyPlace[];
  isSuperAdmin: boolean;
  /** The `commerce_terminate` switch, for a Closing place's line. */
  canEnd?: boolean;
}) {
  const t = useT();
  const first = places.length === 0 && asked.length === 0;
  // The menu's own choice: your pick while it is one of these, else the first.
  const picked = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.place_id));
  const inUse = places.find((p) => p.place_id === picked?.id) ?? places[0] ?? null;
  return (
    <>
    <ClaimSearch browse={first} />
    {first ? (
      <ol className="bg-card grid gap-5 rounded-ds-xl p-6 sm:grid-cols-3">
        {(["1", "2", "3"] as const).map((n) => (
          <li key={n}>
            <p className="type-eyebrow text-muted-foreground">{t(`places.step${n}`)}</p>
            <p className="mt-2 text-ds-subhead">{t(`places.step${n}Sub`)}</p>
          </li>
        ))}
      </ol>
    ) : (
    <OwnedPlacesCard
      id="yours"
      title={t("places.yours")}
      places={places}
      openId={inUse?.place_id ?? null}
      lineOf={(id) => roles[id] || you}
      owns={(id) => owned.includes(id)}
      leaves
      canEnd={canEnd}
      after={
        asked.length > 0
          ? asked.map((p) => {
              const waits = p.state === "pending" && (!p.join || p.join.status === "waiting");
              return (
                <li key={p.place_id} className={ROW_LINE}>
                  <PlaceFace photo={p.photo} />
                  <div className="min-w-0 flex-[1_1_10rem] max-sm:basis-[calc(100%-3.5rem)]">
                    <p className="text-ds-subhead font-semibold break-words">{p.name ?? t("places.unnamed")}</p>
                    <p className="text-muted-foreground">
                      {p.join ? t(`places.join_${p.join.status}`, { name: t("places.joinOwner") }) : t(STATE_KEY[p.state])}
                    </p>
                    {p.state === "rejected" && p.decision_note ? <p className="text-muted-foreground">{t("places.rejectedNote", { note: p.decision_note })}</p> : null}
                  </div>
                  <span className={COL_STATE}>
                    <StatusBox label={t(waits ? "places.label.waiting" : "places.label.ended")} color={waits ? "amber" : "grey"} />
                  </span>
                  <span className={COL_ACTS}>
                    <Link href={claimHref(p.place_id)} className={ROW_PILL}>
                      {t(p.state === "pending" || p.join?.status === "declined" ? "claim.label.view" : "claim.label.claimAgain")}
                    </Link>
                  </span>
                </li>
              );
            })
          : null
      }
    />
    )}
    </>
  );
}
