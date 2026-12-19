"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { type OrganizationPlace, removeOrganizationPlace } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { money } from "@/lib/monitor-format";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ADD_PLACE, placeHomeHref } from "@/lib/routes";
import { forgetShellPlace, keepShellPlaceIn } from "@/lib/shell-place";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The places an organization holds, each with Remove (MESITA-7447). One whose
 *  guests still hold credit is Closing until they spend it. Opening the page also moves the menu's
 *  place to one of them, so the two selectors never disagree. */
export function OrganizationPlacesCard({ organizationId, places, canAdd, canRemove }: { organizationId: string; places: OrganizationPlace[]; canAdd: boolean; canRemove: boolean }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState<OrganizationPlace | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(place: OrganizationPlace, action: "close" | "cancel") {
    setBusy(true);
    setError(null);
    const r = await attempt(removeOrganizationPlace(organizationId, place.place_id, action));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.outcome === "removed") forgetShellPlace(place.place_id);
    setAsking(null);
    router.refresh();
  }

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
              <li key={p.place_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm sm:px-6">
                {p.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.photo} alt="" className="size-8 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="bg-muted size-8 shrink-0 rounded-lg" aria-hidden />
                )}
                <div className="min-w-0 flex-1 basis-24">
                  <p className="line-clamp-2 font-semibold break-words">{name}</p>
                  {p.closing ? (
                    <p className="text-muted-foreground mt-0.5">
                      {p.closing.owed_cents > 0 && p.closing.currency
                        ? t("organization.closingOwes", { amount: money(p.closing.owed_cents, p.closing.currency) })
                        : t("organization.closingReady")}
                    </p>
                  ) : null}
                </div>
                {p.closing ? <StatusBox label={t("organization.label.closing")} color="amber" /> : null}
                {p.closing && canRemove ? (
                  <button type="button" disabled={busy} onClick={() => void act(p, "cancel")} className={ROW_ACTION_CLASS}>
                    {t("organization.label.keepPlace")}
                  </button>
                ) : null}
                {canRemove && (!p.closing || p.closing.owed_cents === 0) ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={t("general.label.remove", { name })}
                    onClick={() => {
                      setError(null);
                      setAsking(p);
                    }}
                    className={ROW_ACTION_CLASS}
                  >
                    {t("general.label.remove2")}
                  </button>
                ) : null}
                <Link href={placeHomeHref(p.place_id, bids)} aria-label={t("tabs.label.open", { name })} className={ROW_ACTION_CLASS}>
                  {t("common.label.open")}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {error && !asking ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-4 mb-4 sm:mx-6")}>{error}</p> : null}
      <ConfirmDialog
        open={asking !== null}
        danger
        title={t("organization.removeTitle", { name: asking?.name ?? t("places.unnamed") })}
        body={t("organization.removeBody")}
        confirmLabel={t("general.label.remove2")}
        busy={busy}
        error={error}
        onConfirm={() => {
          if (asking) void act(asking, "close");
        }}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}
