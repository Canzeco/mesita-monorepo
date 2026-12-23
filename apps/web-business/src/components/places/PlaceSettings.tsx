"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_PAD, ROW_PILL } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { Card } from "@/components/shell/Page";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { type OwnedPlace, removePlace, transferPlace } from "@/lib/api/my-places";
import { attempt } from "@/lib/attempt";
import { day, money, when } from "@/lib/monitor-format";
import { LeavePlace } from "@/components/team/LeavePlace";
import { PLACES, commerceHref, placeTabHref, terminateHref } from "@/lib/routes";
import { forgetShellPlace } from "@/lib/shell-place";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { closingLine } from "./closing-line";
import { useBrowserTimezone } from "./OwnedPlacesCard";

const ROW = cn("flex flex-wrap items-center gap-x-6 gap-y-3", ROW_PAD);

/** Settings › Place (MESITA-7660, Pato 2026-12-22; these sat on each row of
 *  Places before): every life-cycle action of the place, its owner's, one row
 *  each with one line saying what it does (MESITA-7696): Transfer, its
 *  Commerce account, Terminate account, Remove. The Commerce row says the
 *  account's state and leads to Payments › Account; Terminate opens the page
 *  that ends it (MESITA-7751, Pato 2026-12-23), and leaves once it ended. A
 *  place with no account has neither row. Remove says that account must end first. Transfer (MESITA-7469, MESITA-7477) offers the place to another
 *  person by email, who can accept from 24 hours later, for 30 days, and
 *  nothing changes until they do; a place whose guests hold credit cannot be
 *  offered, and its dialog says so and leads to Remove. Remove (MESITA-7447)
 *  takes it off Mesita; while its guests hold credit it is Closing until they
 *  spend it. The server decides every rule; this only draws and asks.
 *  `canEnd` is the `commerce_terminate` switch (MESITA-7699): on, the Closing
 *  line says where the account ends; off, it says support. */
export function PlaceSettings({ place, commerce = null, canEnd = false }: { place: OwnedPlace; commerce?: "selling" | "notSelling" | "ended" | null; canEnd?: boolean }) {
  const t = useT();
  const router = useRouter();
  const { language } = useLanguage();
  const timezone = useBrowserTimezone();
  const [asking, setAsking] = useState(false);
  const [moving, setMoving] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const name = place.name ?? t("places.unnamed");
  const { closing, move, credit } = place;

  async function transfer(change: { action: "offer"; email: string } | { action: "cancel" }) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await attempt(transferPlace(place.place_id, change));
    setBusy(false);
    if (!r.ok) {
      // No answer, or a 500: the server may have written it. Show what is true.
      if (!("status" in r) || r.status >= 500) router.refresh();
      return setError(r.code ? t(`owner.refused.${r.code}`, { defaultValue: r.error }) : r.error);
    }
    if (change.action === "offer" && r.data.email_sent === false) setNotice(t("owner.emailNotSent"));
    setMoving(false);
    setEmail("");
    router.refresh();
  }

  async function remove(action: "close" | "cancel") {
    setBusy(true);
    setError(null);
    const r = await attempt(removePlace(place.place_id, action));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setAsking(false);
    if (r.data.outcome === "removed") {
      // It is no longer yours: the menu forgets it, and Places opens.
      forgetShellPlace(place.place_id);
      return router.replace(PLACES);
    }
    router.refresh();
  }

  return (
    <>
      <Card className="overflow-hidden p-0 sm:p-0">
        <ul className="divide-hairline divide-y">
          <li className={ROW}>
            <div className="min-w-0 flex-[1_1_16rem]">
              <p className="text-ds-headline font-semibold">{t("owner.transferPlace")}</p>
              <p className="text-ds-muted">{t("owner.transferAbout")}</p>
              {move ? (
                <p className="mt-1 break-words">
                  {move.opens_at && move.ends_at
                    ? t("owner.movingToOpens", { email: move.email, opens: when(move.opens_at, timezone, language), ends: day(move.ends_at, timezone, language) })
                    : t("owner.movingTo", { email: move.email })}
                </p>
              ) : null}
            </div>
            {move ? (
              <button type="button" disabled={busy} onClick={() => void transfer({ action: "cancel" })} className={ROW_PILL}>
                {t("owner.label.cancelOffer")}
              </button>
            ) : closing ? null : (
              <button
                type="button"
                disabled={busy}
                aria-label={t("owner.label.moveName", { name })}
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setEmail("");
                  setMoving(true);
                }}
                className={ROW_PILL}
              >
                {t("owner.label.move")}
              </button>
            )}
          </li>
          {commerce ? (
            <li className={ROW}>
              <div className="min-w-0 flex-[1_1_16rem]">
                <p className="flex flex-wrap items-center gap-2 text-ds-headline font-semibold">
                  {t("owner.commerceRow")}
                  <StatusBox
                    label={t(commerce === "selling" ? "owner.label.commerceSelling" : commerce === "ended" ? "owner.label.commerceEnded" : "owner.label.commerceNotSelling")}
                    color={commerce === "selling" ? "green" : commerce === "ended" ? "amber" : "grey"}
                  />
                </p>
                <p className="text-ds-muted">{t("owner.commerceAbout")}</p>
              </div>
              <Link href={commerceHref(place.place_id, "setup")} className={ROW_PILL}>
                {t("owner.label.openCommerce")}
              </Link>
            </li>
          ) : null}
          {commerce && commerce !== "ended" ? (
            <li className={ROW}>
              <div className="min-w-0 flex-[1_1_16rem]">
                <p className="text-ds-headline font-semibold">{t("owner.terminateAccount")}</p>
                <p className="text-ds-muted">{t("owner.terminateAbout")}</p>
              </div>
              <Link href={terminateHref(place.place_id)} className={cn(ROW_PILL, "text-destructive")}>
                {t("commerce.confirm")}
              </Link>
            </li>
          ) : null}
          <li className={ROW}>
            <div className="min-w-0 flex-[1_1_16rem]">
              <p className="flex flex-wrap items-center gap-2 text-ds-headline font-semibold">
                {t("owner.removePlace")}
                {closing ? <StatusBox label={t("owner.label.closing")} color="amber" /> : null}
              </p>
              <p className="text-ds-muted">{t(commerce ? "owner.removeAboutCommerce" : "owner.removeAbout")}</p>
              {closing ? (
                <p className="mt-1">{closingLine(t, closing, canEnd)}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {closing ? (
                <button type="button" disabled={busy} onClick={() => void remove("cancel")} className={ROW_PILL}>
                  {t("owner.label.keepPlace")}
                </button>
              ) : null}
              {!closing || (closing.owed_cents === 0 && !closing.commerce) ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t("general.label.remove", { name })}
                  onClick={() => {
                    setError(null);
                    setAsking(true);
                  }}
                  className={cn(ROW_PILL, "text-destructive")}
                >
                  {t("general.label.remove2")}
                </button>
              ) : null}
            </div>
          </li>
        </ul>
      </Card>
      {error && !asking && !moving ? <p role="alert" className={ERROR_BOX_CLASS}>{error}</p> : null}
      {notice && !moving ? <p role="status" className={ERROR_BOX_CLASS}>{notice}</p> : null}
      <ConfirmDialog
        open={asking}
        danger
        title={t("owner.removeTitle", { name })}
        body={t("owner.removeBody")}
        confirmLabel={t("general.label.remove2")}
        busy={busy}
        error={error}
        onConfirm={() => void remove("close")}
        onCancel={() => setAsking(false)}
      />
      {moving && credit?.blocked ? (
        <ConfirmDialog
          open
          title={t("owner.moveTitle", { name })}
          body={
            <>
              {credit.owed_cents > 0 && credit.currency ? <p className="text-foreground font-medium">{t("owner.moveCredit", { amount: money(credit.owed_cents, credit.currency) })}</p> : null}
              <p className="mt-2">{t("owner.moveBlocked")}</p>
            </>
          }
          confirmLabel={t("general.label.remove2")}
          onConfirm={() => {
            setMoving(false);
            setAsking(true);
          }}
          onCancel={() => setMoving(false)}
        />
      ) : (
        <ConfirmDialog
          open={moving}
          danger
          title={t("owner.moveTitle", { name })}
          body={
            <>
              <label className="text-foreground block font-medium" htmlFor="move-email">
                {t("owner.label.theirEmail")}
              </label>
              <input
                id="move-email"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className={cn(INPUT_BASE, "text-foreground mt-2 h-11 px-3")}
              />
              {credit ? <p className="text-foreground mt-4 font-medium">{t("owner.moveNoCredit")}</p> : null}
              <ol className="mt-3 list-decimal space-y-2 pl-5">
                <li>{t("owner.moveStep1")}</li>
                <li>{t("owner.moveStep2")}</li>
                <li>{t("owner.moveStep3")}</li>
              </ol>
              <p className="mt-3">
                {t("owner.moveExport")}{" "}
                <Link href={placeTabHref(place.place_id, "customers")} target="_blank" className="text-foreground font-medium underline underline-offset-2">
                  {t("owner.label.openActivity")}
                </Link>
              </p>
              <p className="text-foreground mt-3 font-semibold">{t("owner.cannotUndo")}</p>
            </>
          }
          confirmLabel={t("owner.label.sendOffer")}
          busy={busy}
          error={error}
          onConfirm={() => void transfer({ action: "offer", email: email.trim() })}
          onCancel={() => setMoving(false)}
        />
      )}
    </>
  );
}

/** Settings › Team, for an editor or a viewer (MESITA-7696): Leave this
 *  place, one row with one line. The owner never leaves: they transfer or
 *  remove the place on Settings › Place. Once you left, Places opens. */
export function LeaveRow({ placeId, name }: { placeId: string; name: string | null }) {
  const t = useT();
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div className={ROW}>
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="text-ds-headline font-semibold">{t("owner.leavePlace")}</p>
          <p className="text-ds-muted">{t("owner.leaveAbout")}</p>
        </div>
        <LeavePlace placeIds={[placeId]} name={name ?? t("places.unnamed")} after={PLACES} className={cn(ROW_PILL, "text-destructive")} />
      </div>
    </Card>
  );
}
