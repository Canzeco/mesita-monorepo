"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { moveOrganizationPlace, type OrganizationPlace, removeOrganizationPlace } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { day, money, when } from "@/lib/monitor-format";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { ADD_PLACE, placeHomeHref, placeTabHref } from "@/lib/routes";
import { forgetShellPlace, keepShellPlaceIn } from "@/lib/shell-place";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The browser's timezone; UTC on the server and for the first paint. */
const noSubscription = () => () => {};
export function useBrowserTimezone(): string {
  return useSyncExternalStore(noSubscription, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
}

/** The places an organization holds, each with Remove (MESITA-7447) and Move
 *  (MESITA-7469, MESITA-7477): its owner offers one place to another person
 *  by email, who can accept from 24 hours later, and nothing changes until
 *  they do. A place whose guests hold credit cannot be offered: its Move
 *  dialog says so and leads to Remove. One whose guests still hold credit is
 *  Closing until they spend it. Opening the page also moves the menu's place
 *  to one of them, so the two selectors never disagree. */
export function OrganizationPlacesCard({
  organizationId,
  places,
  canAdd,
  canRemove,
  canMove,
}: {
  organizationId: string;
  places: OrganizationPlace[];
  canAdd: boolean;
  canRemove: boolean;
  /** Only the owner moves a place; Mesita staff use Admin. */
  canMove: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState<OrganizationPlace | null>(null);
  const [moving, setMoving] = useState<OrganizationPlace | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { language } = useLanguage();
  const timezone = useBrowserTimezone();

  async function move(place: OrganizationPlace, change: { action: "offer"; email: string } | { action: "cancel" }) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await attempt(moveOrganizationPlace(place.place_id, change));
    setBusy(false);
    if (!r.ok) {
      // No answer, or a 500: the server may have written it. Show what is true.
      if (!("status" in r) || r.status >= 500) router.refresh();
      return setError(r.code ? t(`organization.refused.${r.code}`, { defaultValue: r.error }) : r.error);
    }
    if (change.action === "offer" && r.data.email_sent === false) setNotice(t("organization.emailNotSent"));
    setMoving(null);
    setEmail("");
    router.refresh();
  }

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
                  {p.move ? (
                    <p className="text-muted-foreground mt-0.5 break-words">
                      {p.move.opens_at && p.move.ends_at
                        ? t("organization.movingToOpens", { email: p.move.email, opens: when(p.move.opens_at, timezone, language), ends: day(p.move.ends_at, timezone, language) })
                        : t("organization.movingTo", { email: p.move.email })}
                    </p>
                  ) : null}
                </div>
                {p.move && canMove ? (
                  <button type="button" disabled={busy} onClick={() => void move(p, { action: "cancel" })} className={ROW_ACTION_CLASS}>
                    {t("organization.label.cancelOffer")}
                  </button>
                ) : null}
                {canMove && !p.move && !p.closing ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={t("organization.label.moveName", { name })}
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setEmail("");
                      setMoving(p);
                    }}
                    className={ROW_ACTION_CLASS}
                  >
                    {t("organization.label.move")}
                  </button>
                ) : null}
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
      {error && !asking && !moving ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-4 mb-4 sm:mx-6")}>{error}</p> : null}
      {notice && !moving ? <p role="status" className={cn(ERROR_BOX_CLASS, "mx-4 mb-4 sm:mx-6")}>{notice}</p> : null}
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
      {moving?.credit?.blocked ? (
        <ConfirmDialog
          open
          title={t("organization.moveTitle", { name: moving.name ?? t("places.unnamed") })}
          body={
            <>
              {moving.credit.owed_cents > 0 && moving.credit.currency ? (
                <p className="text-foreground font-medium">{t("organization.moveCredit", { amount: money(moving.credit.owed_cents, moving.credit.currency) })}</p>
              ) : null}
              <p className="mt-2">{t("organization.moveBlocked")}</p>
            </>
          }
          confirmLabel={canRemove ? t("general.label.remove2") : t("common.label.close")}
          onConfirm={() => {
            const place = moving;
            setMoving(null);
            if (canRemove) setAsking(place);
          }}
          onCancel={() => setMoving(null)}
        />
      ) : (
        <ConfirmDialog
          open={moving !== null}
          danger
          title={t("organization.moveTitle", { name: moving?.name ?? t("places.unnamed") })}
          body={
            <>
              <label className="text-foreground block font-medium" htmlFor="move-email">
                {t("organization.label.theirEmail")}
              </label>
              <input
                id="move-email"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className={cn(INPUT_BASE, "text-foreground mt-1.5 h-11 px-3")}
              />
              {moving?.credit ? <p className="text-foreground mt-4 font-medium">{t("organization.moveNoCredit")}</p> : null}
              <ol className="mt-3 list-decimal space-y-1.5 pl-5">
                <li>{t("organization.moveStep1")}</li>
                <li>{t("organization.moveStep2")}</li>
                <li>{t("organization.moveStep3")}</li>
              </ol>
              {moving ? (
                <p className="mt-3">
                  {t("organization.moveExport")}{" "}
                  <Link href={placeTabHref(moving.place_id, "customers")} target="_blank" className="text-foreground font-medium underline underline-offset-2">
                    {t("organization.label.openActivity")}
                  </Link>
                </p>
              ) : null}
              <p className="text-foreground mt-3 font-semibold">{t("organization.cannotUndo")}</p>
            </>
          }
          confirmLabel={t("organization.label.sendOffer")}
          busy={busy}
          error={error}
          onConfirm={() => {
            if (moving) void move(moving, { action: "offer", email: email.trim() });
          }}
          onCancel={() => setMoving(null)}
        />
      )}
    </PlainCard>
  );
}
