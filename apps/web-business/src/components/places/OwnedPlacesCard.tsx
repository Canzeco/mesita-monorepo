"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { COL_ACTS, COL_MID, COL_STATE, Module, PlaceFace, ROW_LINE, ROW_PILL, ROW_WORD, UseState } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { LeavePlace } from "@/components/team/LeavePlace";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { type OwnedPlace, answerPlaceOpen, removePlace, transferPlace } from "@/lib/api/my-places";
import { attempt } from "@/lib/attempt";
import { day, money, when } from "@/lib/monitor-format";
import { usePlaceTabFlags } from "@/lib/place-tab";
import { placeHomeHref, placeTabHref } from "@/lib/routes";
import { forgetShellPlace } from "@/lib/shell-place";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The browser's timezone; UTC on the server and for the first paint. */
const noSubscription = () => () => {};
export function useBrowserTimezone(): string {
  return useSyncExternalStore(noSubscription, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
}

/** The Places module of the Places page (MESITA-7548's table; MESITA-7554:
 *  no organization holds them): a row a place. The row opens its
 *  place; its state is In use or Switch. Its owner also gets Remove
 *  (MESITA-7447) and Transfer (MESITA-7469, MESITA-7477; "Move" before): offer
 *  one place to another person by email, who can accept from 24 hours later,
 *  and nothing changes until they do. A place whose guests hold credit cannot
 *  be offered: its dialog says so and leads to Remove. One whose guests still
 *  hold credit is Closing until they spend it. */
export function OwnedPlacesCard({
  id,
  title,
  places,
  openId = null,
  lineOf,
  canRemove,
  canMove,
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
  canRemove: boolean;
  /** Only the owner transfers a place; Mesita staff use Admin. */
  canMove: boolean;
  /** Whether the place is yours: Transfer and Remove show only there. */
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
  const router = useRouter();
  const [asking, setAsking] = useState<OwnedPlace | null>(null);
  const [moving, setMoving] = useState<OwnedPlace | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { language } = useLanguage();
  const timezone = useBrowserTimezone();

  async function move(place: OwnedPlace, change: { action: "offer"; email: string } | { action: "cancel" }) {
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
    setMoving(null);
    setEmail("");
    router.refresh();
  }

  async function answerOpen(place: OwnedPlace) {
    setBusy(true);
    setError(null);
    const r = await attempt(answerPlaceOpen(place.place_id));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setNotice(t("owner.reportedThanks"));
    router.refresh();
  }

  async function act(place: OwnedPlace, action: "close" | "cancel") {
    setBusy(true);
    setError(null);
    const r = await attempt(removePlace(place.place_id, action));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.outcome === "removed") forgetShellPlace(place.place_id);
    setAsking(null);
    router.refresh();
  }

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
            // Transfer and Remove are its owner's; anyone else on its team leaves.
            const mine = owns(p.place_id);
            const mayMove = canMove && mine;
            const mayRemove = canRemove && mine;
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
                        : p.closing.commerce
                          ? null
                          : t("owner.closingReady")}
                      {p.closing.commerce ? ` ${t(p.closing.commerce === "open" ? "owner.closingCommerce" : "owner.closingDebt")}` : null}
                    </p>
                  ) : null}
                  {p.reported ? (
                    <p className="text-muted-foreground">{t(p.reported.signal === "credits" ? "owner.reportedCredits" : "owner.reportedClosed")}</p>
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
                  {p.reported ? (
                    <button type="button" disabled={busy} onClick={() => void answerOpen(p)} className={ROW_PILL}>
                      {t("owner.label.weAreOpen")}
                    </button>
                  ) : null}
                  {p.move && mayMove ? (
                    <button type="button" disabled={busy} onClick={() => void move(p, { action: "cancel" })} className={ROW_PILL}>
                      {t("owner.label.cancelOffer")}
                    </button>
                  ) : null}
                  {mayMove && !p.move && !p.closing ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={t("owner.label.moveName", { name })}
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setEmail("");
                        setMoving(p);
                      }}
                      className={ROW_WORD}
                    >
                      {t("owner.label.move")}
                    </button>
                  ) : null}
                  {p.closing && mayRemove ? (
                    <button type="button" disabled={busy} onClick={() => void act(p, "cancel")} className={ROW_PILL}>
                      {t("owner.label.keepPlace")}
                    </button>
                  ) : null}
                  {mayRemove && (!p.closing || (p.closing.owed_cents === 0 && !p.closing.commerce)) ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={t("general.label.remove", { name })}
                      onClick={() => {
                        setError(null);
                        setAsking(p);
                      }}
                      className={ROW_WORD}
                    >
                      {t("general.label.remove2")}
                    </button>
                  ) : null}
                  {!mine && leaves ? <LeavePlace placeIds={[p.place_id]} name={name} /> : null}
                </span>
              </li>
            );
          })}
          {after}
        </ul>
      )}
      {error && !asking && !moving ? <p role="alert" className={cn(ERROR_BOX_CLASS, "m-4 sm:mx-6")}>{error}</p> : null}
      {notice && !moving ? <p role="status" className={cn(ERROR_BOX_CLASS, "m-4 sm:mx-6")}>{notice}</p> : null}
      <ConfirmDialog
        open={asking !== null}
        danger
        title={t("owner.removeTitle", { name: asking?.name ?? t("places.unnamed") })}
        body={t("owner.removeBody")}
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
          title={t("owner.moveTitle", { name: moving.name ?? t("places.unnamed") })}
          body={
            <>
              {moving.credit.owed_cents > 0 && moving.credit.currency ? (
                <p className="text-foreground font-medium">{t("owner.moveCredit", { amount: money(moving.credit.owed_cents, moving.credit.currency) })}</p>
              ) : null}
              <p className="mt-2">{t("owner.moveBlocked")}</p>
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
          title={t("owner.moveTitle", { name: moving?.name ?? t("places.unnamed") })}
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
              {moving?.credit ? <p className="text-foreground mt-4 font-medium">{t("owner.moveNoCredit")}</p> : null}
              <ol className="mt-3 list-decimal space-y-2 pl-5">
                <li>{t("owner.moveStep1")}</li>
                <li>{t("owner.moveStep2")}</li>
                <li>{t("owner.moveStep3")}</li>
              </ol>
              {moving ? (
                <p className="mt-3">
                  {t("owner.moveExport")}{" "}
                  <Link href={placeTabHref(moving.place_id, "customers")} target="_blank" className="text-foreground font-medium underline underline-offset-2">
                    {t("owner.label.openActivity")}
                  </Link>
                </p>
              ) : null}
              <p className="text-foreground mt-3 font-semibold">{t("owner.cannotUndo")}</p>
            </>
          }
          confirmLabel={t("owner.label.sendOffer")}
          busy={busy}
          error={error}
          onConfirm={() => {
            if (moving) void move(moving, { action: "offer", email: email.trim() });
          }}
          onCancel={() => setMoving(null)}
        />
      )}
    </Module>
  );
}
