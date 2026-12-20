"use client";

// The Premier card's button while Mesita Business sells the yearly
// subscription (MESITA-7478). One state at a time: Subscribe; Cancel renewal
// (asked twice, since it ends Premier at the paid days' end); Keep renewing;
// Pay now for a failed renewal; or one line for a reader who cannot act.
// Only the owner whose card pays changes the renewal.

import { useState } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { type PremierSubscribe, type PremierSubscription, setPremierRenewal, startPremier } from "@/lib/api/premier";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { CTA_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { REFUSED } from "./premier-plans";

const GOLD = cn(CTA_BUTTON_CLASS, "h-12 w-full justify-center bg-[#E9C46A] text-neutral-950 disabled:opacity-60");
const QUIET = "h-12 w-full rounded-full border border-white/25 text-sm font-semibold text-neutral-50 transition hover:bg-white/10 disabled:opacity-60";
const LINE = "text-sm text-neutral-300";

/** The line under the price: when it renews, ends or first charges. */
export function subscriptionNote(
  t: ReturnType<typeof useT>,
  sub: PremierSubscription | null,
  offer: PremierSubscribe | null,
  lng?: string,
): string {
  const date = (iso: string | null) => (iso ? day(iso, undefined, lng) : "");
  if (sub) {
    if (sub.status === "past_due") return t("premier.sub.pastDue");
    if (sub.renews) return sub.period_end ? t("premier.sub.renewsOn", { date: date(sub.period_end) }) : t("premier.sub.yearly");
    if (sub.stop_reason === "owner_changed") return t("premier.sub.ownerChanged");
    return sub.period_end ? t("premier.sub.wontRenew", { date: date(sub.period_end) }) : t("premier.sub.wontRenewPlain");
  }
  if (offer?.first_charge_at) return t("premier.sub.firstCharge", { date: date(offer.first_charge_at) });
  return t("premier.sub.yearly");
}

export function SubscriptionAction({
  placeId,
  flowId,
  sub,
  offer,
  ownerOnly,
  locked,
  onChanged,
  onError,
}: {
  placeId: string;
  flowId: string | null;
  sub: PremierSubscription | null;
  offer: PremierSubscribe | null;
  /** The reader may not buy here (an editor). */
  ownerOnly: boolean;
  /** The page is settling a Checkout: nothing can be pressed. */
  locked: boolean;
  onChanged: (sub: PremierSubscription | null) => void;
  onError: (message: string | null) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function subscribe() {
    setBusy(true);
    onError(null);
    const res = await startPremier(placeId, `${window.location.origin}/places/${placeId}/premier`, flowId);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(false);
    onError(res.code && REFUSED.has(res.code) ? t(`premier.refused.${res.code}`) : res.error);
  }

  async function renewal(renew: boolean) {
    setBusy(true);
    onError(null);
    const res = await setPremierRenewal(placeId, renew);
    setBusy(false);
    setAsking(false);
    if (!res.ok) {
      onError(res.code === "owner_only" ? t("premier.sub.notMine") : res.error);
      return;
    }
    onChanged(res.data.subscription);
  }

  const lock = (words: string) => (
    <p className={cn("flex items-start gap-2", LINE)}>
      <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
      <span>{words}</span>
    </p>
  );

  if (sub) {
    if (!sub.mine) return lock(t("premier.sub.notMine"));
    if (asking) {
      return (
        <div className="flex flex-col gap-3">
          <p className={LINE} role="status">
            {sub.period_end ? t("premier.sub.cancelAsk", { date: day(sub.period_end, undefined, language) }) : t("premier.sub.cancelAskPlain")}
          </p>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setAsking(false)} disabled={busy} className={GOLD}>
              {t("premier.label.keepIt")}
            </button>
            <button type="button" onClick={() => renewal(false)} disabled={busy} className={QUIET}>
              {busy ? t("premier.label.saving") : t("premier.label.turnOffRenewal")}
            </button>
          </div>
        </div>
      );
    }
    if (sub.status === "past_due") {
      return (
        <div className="flex flex-col gap-2">
          {sub.invoice_url ? (
            <a href={sub.invoice_url} target="_blank" rel="noopener noreferrer" className={GOLD}>
              {t("premier.label.payNow")}
            </a>
          ) : null}
          {sub.renews ? (
            <button type="button" onClick={() => setAsking(true)} disabled={busy || locked} className={QUIET}>
              {t("premier.label.cancelRenewal")}
            </button>
          ) : null}
        </div>
      );
    }
    if (sub.renews) {
      return (
        <button type="button" onClick={() => setAsking(true)} disabled={busy || locked} className={QUIET}>
          {t("premier.label.cancelRenewal")}
        </button>
      );
    }
    // Renewal the owner turned off themself can be turned back on; one that
    // Mesita stopped (the place changed owner, or is off) cannot.
    if (sub.stop_reason === "owner") {
      return (
        <button type="button" onClick={() => renewal(true)} disabled={busy || locked} className={GOLD}>
          {busy ? t("premier.label.saving") : t("premier.label.keepRenewing")}
        </button>
      );
    }
    return null;
  }

  if (ownerOnly || offer?.code === "owner_only") return lock(t("premier.ownerOnly"));
  if (offer?.available) {
    return (
      <button type="button" onClick={subscribe} disabled={busy || locked} className={GOLD}>
        {busy ? t("premier.label.openingCheckout") : t("premier.label.subscribe")}
      </button>
    );
  }
  const code = offer?.code && REFUSED.has(offer.code) ? offer.code : "not_available";
  return <p className={LINE}>{t(`premier.refused.${code}`)}</p>;
}
