"use client";

import Link from "next/link";
import { useEffect } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";
import type { OrganizationPlace } from "@/lib/api/organization";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ADD_PLACE, placeHomeHref } from "@/lib/routes";
import { keepShellPlaceIn } from "@/lib/shell-place";
import { cn } from "@/lib/utils";

/** The places an organization holds. Opening the page also moves the menu's
 *  place to one of them, so the two selectors never disagree. */
export function OrganizationPlacesCard({ places, canAdd }: { places: OrganizationPlace[]; canAdd: boolean }) {
  const t = useT();
  const { bids } = usePlaceTabFlags();
  useEffect(() => keepShellPlaceIn(places.map((p) => ({ id: p.place_id, name: p.name, photo: p.photo }))), [places]);
  return (
    <PlainCard
      title={
        <>
          {t("common.label.places")} <span className="text-muted-foreground ml-1 font-sans text-sm font-medium tabular-nums">{places.length}</span>
        </>
      }
      right={canAdd ? <Link href={ADD_PLACE} className={ROW_ACTION_CLASS}>{t("tabs.label.addAPlace")}</Link> : null}
    >
      {places.length === 0 ? (
        <p className={cn("text-muted-foreground border-hairline border-t text-sm", ROW_PAD)}>{t("organization.noPlaces")}</p>
      ) : (
        <ul className="divide-hairline border-hairline divide-y border-t">
          {places.map((p) => {
            const name = p.name ?? t("places.unnamed");
            return (
              <li key={p.place_id} className={cn("flex items-center gap-3 text-sm", ROW_PAD)}>
                {p.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.photo} alt="" className="size-10 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="bg-muted size-10 shrink-0 rounded-xl" aria-hidden />
                )}
                <span className="line-clamp-2 min-w-0 flex-1 font-semibold break-words">{name}</span>
                <Link href={placeHomeHref(p.place_id, bids)} aria-label={t("tabs.label.open", { name })} className={ROW_ACTION_CLASS}>
                  {t("common.label.open")}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </PlainCard>
  );
}
