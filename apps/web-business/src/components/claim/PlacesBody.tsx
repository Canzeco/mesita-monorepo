"use client";

// The Places module of the Places page (MESITA-7548's table; MESITA-7554: no
// organization). Every place you are on, a row each, then every claim and ask
// to join with no seat yet, tagged Waiting or Ended, each with its next action
// (MESITA-5769: View opens the waiting panel, Claim again starts over). Add a
// place, the module's one button, opens the search inside it and becomes
// Cancel. With no place yet the search is open, with nothing to cancel; so
// does a return from Checkout, which the search finishes.

import Link from "next/link";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { OwnedPlacesCard } from "@/components/places/OwnedPlacesCard";
import { COL_ACTS, COL_STATE, PlaceFace, ROW_LINE, ROW_PILL, ROW_PILL_MAIN } from "@/components/place-manage/SettingsRows";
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
  canAdd,
  canRemove,
  canMove,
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
  canAdd: boolean;
  canRemove: boolean;
  canMove: boolean;
}) {
  const t = useT();
  const first = canAdd && places.length === 0;
  const params = useSearchParams();
  const [adding, setAdding] = useState(() => params.has("add") || params.has("place_create"));
  const open = canAdd && (first || adding);
  // The menu's own choice: your pick while it is one of these, else the first.
  const picked = useTrustedShellPlace(isSuperAdmin, places.map((p) => p.place_id));
  const inUse = places.find((p) => p.place_id === picked?.id) ?? places[0] ?? null;
  return (
    <OwnedPlacesCard
      id="find"
      title={t("common.label.places")}
      places={places}
      openId={inUse?.place_id ?? null}
      lineOf={(id) => roles[id] || you}
      canRemove={canRemove}
      canMove={canMove}
      owns={(id) => owned.includes(id)}
      leaves
      right={
        !canAdd || first ? null : open ? (
          <button type="button" onClick={() => setAdding(false)} className={ROW_PILL}>
            {t("common.label.cancel")}
          </button>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={ROW_PILL_MAIN}>
            <PlusIcon size={14} weight="bold" aria-hidden />
            {t("tabs.label.addAPlace")}
          </button>
        )
      }
      open={open ? <ClaimSearch bare browse={first} /> : null}
      after={
        asked.length > 0
          ? asked.map((p) => {
              const waits = p.state === "pending" && (!p.join || p.join.status === "waiting");
              return (
                <li key={p.place_id} className={ROW_LINE}>
                  <PlaceFace photo={p.photo} />
                  <div className="min-w-0 flex-[1_1_10rem] max-sm:basis-[calc(100%-3.5rem)]">
                    <p className="text-[0.9375rem] font-semibold break-words">{p.name ?? t("places.unnamed")}</p>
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
  );
}
