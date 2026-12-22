"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { COL_ACTS, COL_MID, COL_STATE, Module, PlaceFace, ROW_LINE, ROW_PILL, UseState } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { LeavePlace } from "@/components/team/LeavePlace";
import { useLanguage, useT } from "@/i18n/useT";
import type { OwnedPlace } from "@/lib/api/my-places";
import { day, money, when } from "@/lib/monitor-format";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { placeHomeHref, settingsHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** The browser's timezone; UTC on the server and for the first paint. */
const noSubscription = () => () => {};
export function useBrowserTimezone(): string {
  return useSyncExternalStore(noSubscription, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
}

/** The Places module of the Places page (MESITA-7548's table; MESITA-7554:
 *  no organization holds them): a row a place. The row opens its
 *  place; its state is In use or Switch, or Closing while its owner takes it
 *  out and guests still hold credit, and an open transfer offer says who it
 *  waits for. Anyone on its team but the owner leaves it here. Transfer and
 *  Remove are the place's own: Settings › Place (PlaceSettings, MESITA-7660). */
export function OwnedPlacesCard({
  id,
  title,
  places,
  openId = null,
  lineOf,
  owns = () => true,
  leaves = false,
  right,
  open,
  after,
}: {
  id?: string;
  title: string;
  places: OwnedPlace[];
  openId?: string | null;
  /** The "You are" column: your role there. */
  lineOf?: (placeId: string) => string | null;
  /** Whether the place is yours: an owner never leaves. */
  owns?: (placeId: string) => boolean;
  /** An editor or a viewer leaves a place that is not theirs (MESITA-7554). */
  leaves?: boolean;
  /** The module's one button, and what it opened. */
  right?: React.ReactNode;
  open?: React.ReactNode;
  /** More rows of the same table: what waits for an answer. */
  after?: React.ReactNode;
}) {
  const t = useT();
  const { language } = useLanguage();
  const timezone = useBrowserTimezone();

  const { bids } = usePlaceTabFlags();
  return (
    <Module id={id} title={title} count={places.length} right={right} open={open} heads={places.length === 0 && !after ? undefined : [t("owner.label.place"), t("owner.label.youAre"), t("owner.label.state")]}>
      {places.length === 0 && !after ? (
        open ? null : <p className={cn(ROW_LINE, "text-muted-foreground")}>{t("owner.noPlaces")}</p>
      ) : (
        <ul className="divide-hairline divide-y">
          {places.map((p) => {
            const name = p.name ?? t("places.unnamed");
            const on = p.place_id === openId;
            // Its owner transfers or removes it in Settings › Place; anyone else on its team leaves.
            const mine = owns(p.place_id);
            return (
              <li key={p.place_id} className={cn(ROW_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 transition-colors")}>
                <PlaceFace photo={p.photo} />
                {/* On a phone the name takes the first line, its state and actions the second. */}
                <div className="min-w-0 flex-[1_1_10rem] max-sm:basis-[calc(100%-3.5rem)]">
                  {/* The link covers the row; its buttons sit above it. */}
                  <Link
                    href={placeHomeHref(p.place_id, bids)}
                    aria-current={on ? "true" : undefined}
                    className={cn("line-clamp-2 text-ds-subhead break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", on ? "font-bold" : "font-semibold")}
                  >
                    {name}
                  </Link>
                  {p.closing ? (
                    <p className="text-muted-foreground">
                      {p.closing.owed_cents > 0 && p.closing.currency
                        ? t("owner.closingOwes", { amount: money(p.closing.owed_cents, p.closing.currency) })
                        : t("owner.closingReady")}
                    </p>
                  ) : null}
                  {p.move ? (
                    <p className="text-muted-foreground break-words">
                      {p.move.opens_at && p.move.ends_at
                        ? t("owner.movingToOpens", { email: p.move.email, opens: when(p.move.opens_at, timezone, language), ends: day(p.move.ends_at, timezone, language) })
                        : t("owner.movingTo", { email: p.move.email })}
                    </p>
                  ) : null}
                </div>
                <span className={COL_MID}>{lineOf?.(p.place_id)}</span>
                <span className={COL_STATE}>{p.closing ? <StatusBox label={t("owner.label.closing")} color="amber" /> : <UseState on={on} />}</span>
                <span className={COL_ACTS}>
                  {mine && (p.closing || p.move) ? (
                    <Link href={settingsHref(p.place_id, "place")} className={ROW_PILL}>
                      {t("profile.label.settings")}
                    </Link>
                  ) : null}
                  {!mine && leaves ? <LeavePlace placeIds={[p.place_id]} name={name} /> : null}
                </span>
              </li>
            );
          })}
          {after}
        </ul>
      )}
    </Module>
  );
}
