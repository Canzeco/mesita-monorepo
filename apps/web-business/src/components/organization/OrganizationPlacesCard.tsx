"use client";

import Link from "next/link";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { PlaceFace, PlainCard, ROW_LINE, ROW_PILL, ROW_WORD, RowCount } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { moveOrganizationPlace, type OrganizationPlace, removeOrganizationPlace } from "@/lib/api/organization";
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

/** The places of one organization (MESITA-7533), on Places for the one the
 *  menu names and, for Mesita staff, on the organization's own page. A row
 *  opens its place; a tick marks the open one. Its owner also gets Remove
 *  (MESITA-7447) and Move (MESITA-7469, MESITA-7477): offer one place to
 *  another person by email, who can accept from 24 hours later, and nothing
 *  changes until they do. A place whose guests hold credit cannot be offered:
 *  its Move dialog says so and leads to Remove. One whose guests still hold
 *  credit is Closing until they spend it. */
export function OrganizationPlacesCard({
  organizationId = null,
  title,
  places,
  openId = null,
  lineOf,
  canRemove,
  canMove,
  sub,
  right,
  pill = false,
}: {
  /** Null: places no organization you own holds, so nothing to remove. */
  organizationId?: string | null;
  title: string;
  places: OrganizationPlace[];
  openId?: string | null;
  /** The grey line under a place with nothing else to say. */
  lineOf?: (placeId: string) => string | null;
  canRemove: boolean;
  /** Only the owner moves a place; Mesita staff use Admin. */
  canMove: boolean;
  /** Places (MESITA-7544): the big head with its grey line and one action,
   *  and each row ends in In use or Switch instead of a tick. */
  sub?: string;
  right?: React.ReactNode;
  pill?: boolean;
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
    if (!organizationId) return;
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
  return (
    <PlainCard outside big={pill} title={title} sub={sub} right={pill ? right : <RowCount n={places.length} />}>
      {places.length === 0 ? (
        <p className={cn(ROW_LINE, "text-muted-foreground")}>{t("organization.noPlaces")}</p>
      ) : (
        <ul className="divide-hairline divide-y">
          {places.map((p) => {
            const name = p.name ?? t("places.unnamed");
            const open = p.place_id === openId;
            const line = p.closing || p.move ? null : lineOf?.(p.place_id);
            return (
              <li key={p.place_id} className={cn(ROW_LINE, "hover:bg-muted/50 focus-within:bg-muted/50 transition-colors")}>
                <PlaceFace photo={p.photo} />
                {/* On a phone (MESITA-7544) the name takes the first line and the actions the second, In use or Switch at its end. */}
                <div className={cn("min-w-0 flex-[1_1_10rem]", pill && "max-sm:basis-[calc(100%-3.5rem)]")}>
                  {/* The link covers the row; its buttons sit above it. */}
                  <Link
                    href={placeHomeHref(p.place_id, bids)}
                    aria-current={open ? "true" : undefined}
                    className={cn("line-clamp-2 text-[0.9375rem] break-words outline-hidden after:absolute after:inset-0 after:content-[''] focus-visible:underline", open ? "font-bold" : "font-semibold")}
                  >
                    {name}
                  </Link>
                  {line ? <p className="text-muted-foreground">{line}</p> : null}
                  {p.closing ? (
                    <p className="text-muted-foreground">
                      {p.closing.owed_cents > 0 && p.closing.currency
                        ? t("organization.closingOwes", { amount: money(p.closing.owed_cents, p.closing.currency) })
                        : t("organization.closingReady")}
                    </p>
                  ) : null}
                  {p.move ? (
                    <p className="text-muted-foreground break-words">
                      {p.move.opens_at && p.move.ends_at
                        ? t("organization.movingToOpens", { email: p.move.email, opens: when(p.move.opens_at, timezone, language), ends: day(p.move.ends_at, timezone, language) })
                        : t("organization.movingTo", { email: p.move.email })}
                    </p>
                  ) : null}
                </div>
                {p.move && canMove ? (
                  <button type="button" disabled={busy} onClick={() => void move(p, { action: "cancel" })} className={ROW_PILL}>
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
                    className={ROW_WORD}
                  >
                    {t("organization.label.move")}
                  </button>
                ) : null}
                {p.closing ? <StatusBox label={t("organization.label.closing")} color="amber" /> : null}
                {p.closing && canRemove ? (
                  <button type="button" disabled={busy} onClick={() => void act(p, "cancel")} className={ROW_PILL}>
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
                    className={ROW_WORD}
                  >
                    {t("general.label.remove2")}
                  </button>
                ) : null}
                {pill ? (
                  // Not a button: the row's link opens the place, which is the switch.
                  <span className={cn("inline-flex h-9 w-28 shrink-0 items-center max-sm:ml-auto justify-center gap-1.5 rounded-full border text-sm font-semibold", open ? "bg-foreground text-background border-transparent" : "border-border bg-card")}>
                    {open ? <CheckIcon size={14} weight="bold" aria-hidden /> : null}
                    {t(open ? "places.label.inUse" : "places.label.switch")}
                  </span>
                ) : openId ? (
                  <span className="flex w-5 shrink-0 justify-center">{open ? <CheckIcon size={18} weight="bold" aria-hidden /> : null}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {error && !asking && !moving ? <p role="alert" className={cn(ERROR_BOX_CLASS, "m-4 sm:mx-6")}>{error}</p> : null}
      {notice && !moving ? <p role="status" className={cn(ERROR_BOX_CLASS, "m-4 sm:mx-6")}>{notice}</p> : null}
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
