"use client";

import { useState } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { openPremierPortal, type PremierSubscription, setPremierRenewal, upgradePremierToMax } from "@/lib/api/premier";
import { Card } from "@/components/shell/Page";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { CTA_BUTTON_CLASS, ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { LEVEL_NAME } from "./premier-plans";

/** The running subscription (MESITA-6473): tier, renewal date, the yearly
 *  price, who pays, the renewal toggle, Upgrade to Max and the Customer
 *  Portal. Every permission is the read's; the server refuses the rest. */
export function SubscriptionCard({
  placeId,
  sub,
  onChanged,
}: {
  placeId: string;
  sub: PremierSubscription;
  onChanged: (next: PremierSubscription) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState<"renewal" | "upgrade" | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const here = () => `${window.location.origin}/places/${placeId}/premier`;
  const date = sub.period_end ? day(sub.period_end, undefined, language) : null;
  // Turning renewal on is only offered where the server allows it.
  const toggleable = sub.can_toggle && (sub.renews || sub.can_turn_on);

  async function flip() {
    setBusy("renewal");
    setError(null);
    const res = await setPremierRenewal(placeId, !sub.renews);
    setBusy(null);
    if (res.ok) onChanged({ ...sub, renews: res.data.renews });
    else setError(res.error);
  }

  async function upgrade() {
    setBusy("upgrade");
    setError(null);
    setNote(null);
    const res = await upgradePremierToMax(placeId, here());
    if (res.ok && res.data.url) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    if (res.ok) setNote(t(res.data.pending ? "premier.sub.upgradePending" : "premier.sub.upgraded"));
    else setError(res.code === "upgrade_blocked_past_due" ? t("premier.sub.upgradePastDue") : res.error);
  }

  async function portal() {
    setBusy("portal");
    setError(null);
    const res = await openPremierPortal(here());
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    setError(res.error);
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h3 className="font-display text-xl font-semibold tracking-tight">{t("premier.sub.title", { plan: LEVEL_NAME[sub.tier] })}</h3>
          <p className="mt-1 text-sm">
            {date ? <span className="font-semibold">{t(sub.renews ? "premier.sub.renewsOn" : "premier.sub.endsOn", { date })}</span> : null}
          </p>
          {sub.status === "past_due" ? (
            <p className="text-destructive mt-1 text-sm" role="status">{t("premier.sub.pastDue")}</p>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
            <dt className="text-muted-foreground text-xs">{t("premier.sub.priceLabel")}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{t("premier.sub.price", { amount: moneyLabel(sub.price_cents, sub.currency) })}</dd>
          </div>
          <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
            <dt className="text-muted-foreground text-xs">{t("premier.sub.payerLabel")}</dt>
            <dd className="mt-0.5 font-semibold">{t(sub.payer === "you" ? "premier.sub.payerYou" : "premier.sub.payerGuest")}</dd>
          </div>
        </dl>
      </div>

      {sub.can_toggle ? (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              role="switch"
              checked={sub.renews}
              aria-checked={sub.renews}
              disabled={busy !== null || !toggleable}
              onChange={flip}
              className="size-5 accent-neutral-950"
            />
            Renew every year
          </label>
          {!sub.renews && !sub.can_turn_on ? <p className="text-muted-foreground text-sm">{t("premier.sub.guestRenewalOff")}</p> : null}
        </div>
      ) : (
        <p className="text-muted-foreground flex items-start gap-2 text-sm">
          <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          <span>{t("premier.ownerOnly")}</span>
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        {sub.upgrade === "available" ? (
          <button
            type="button"
            onClick={upgrade}
            disabled={busy !== null}
            className={cn(CTA_BUTTON_CLASS, "h-11 justify-center bg-[#E9C46A] text-neutral-950 disabled:opacity-60")}
          >
            {busy === "upgrade" ? "Upgrading…" : "Upgrade to Max"}
          </button>
        ) : null}
        {sub.payer === "you" ? (
          <button
            type="button"
            onClick={portal}
            disabled={busy !== null}
            className="border-border hover:bg-muted h-11 rounded-full border px-5 text-sm font-semibold disabled:opacity-60"
          >
            {busy === "portal" ? "Opening…" : "Manage card and invoices"}
          </button>
        ) : null}
      </div>
      {sub.upgrade === "available" ? <p className="text-muted-foreground text-xs">{t("premier.sub.upgradeNote")}</p> : null}
      {sub.upgrade === "past_due" ? <p className="text-muted-foreground text-sm">{t("premier.sub.upgradePastDue")}</p> : null}
      {note ? <p className="bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm" role="status">{note}</p> : null}
      {error ? <p className={ERROR_BOX_CLASS} role="alert">{error}</p> : null}
    </Card>
  );
}
