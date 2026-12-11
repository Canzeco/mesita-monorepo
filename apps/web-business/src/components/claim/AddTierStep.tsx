"use client";

// Add and claim's tier step (MESITA-6478; MESITA-6697): "Add place" (US$10)
// and "Add place with Premier" (US$130) before payment, a referral code off
// either one (MESITA-6759), the server's pick first, as the phone's Add a place card shows it
// (apps/mobile paid-add-card.tsx). Each row is the server's total; Pro and
// Max say when and at what they renew. Choosing a tier grants no control of
// the place: the claim follows as always. Product names stay English.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { AddTierOption, AddTiers } from "@/lib/business-api";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";
import { AddCodeField, type AddCode } from "./AddCodeField";

export const TIER_NAME: Record<0 | 1 | 2, string> = { 0: "Add place", 1: "Add place with Premier", 2: "Premier Max" };
// The names on screen come from `add.tiers.name.*` (MESITA-6697); TIER_NAME is
// the English fallback for other readers.

/** "US$10": dollars, never a bare "$" (it reads as pesos). */
export const addPrice = (cents: number): string => moneyLabel(cents, "USD");

/** The option picked first: the server's recommended (Standard), else the first. */
export function firstPlan(options: readonly AddTierOption[]): 0 | 1 | 2 {
  return options.find((o) => o.recommended)?.plan ?? options[0]?.plan ?? 0;
}

export function AddTierStep({
  tiers,
  plan,
  disabled,
  onPlan,
  code,
}: {
  tiers: AddTiers;
  plan: 0 | 1 | 2;
  disabled: boolean;
  onPlan: (plan: 0 | 1 | 2) => void;
  code: AddCode;
}) {
  const t = useT();
  const { language } = useLanguage();
  const day = (on: string) => {
    const d = new Date(`${on}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? on : d.toLocaleDateString(dateLocale(language), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };
  const noRefund = tiers.noRefund ? (language.startsWith("es") ? tiers.noRefund.es : tiers.noRefund.en) : null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t("add.tiers.pickOne")}</p>
      <div role="radiogroup" aria-label="Add place, with or without Premier" className="flex flex-col gap-2">
        {tiers.options.map((o) => {
          const on = o.plan === plan;
          return (
            <button
              key={o.plan}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => onPlan(o.plan)}
              className={`flex items-center gap-3 rounded-2xl border p-3 text-left disabled:opacity-60 ${on ? "border-foreground border-2" : "border-border"}`}
            >
              <span className={`size-4 shrink-0 rounded-full border-2 ${on ? "border-foreground bg-foreground" : "border-border"}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{o.plan === 2 ? TIER_NAME[2] : t(`add.tiers.name.${o.plan}`)}</span>
                <span className="text-muted-foreground block text-xs">{o.plan === 2 ? "" : t(`add.tiers.plan.${o.plan}`)}</span>
                {o.renewal ? (
                  <span className="text-muted-foreground block text-xs">
                    {t("add.tiers.renews", { date: day(o.renewal.on), price: addPrice(o.renewal.cents) })}
                  </span>
                ) : null}
                {o.recommended ? <span className="block text-xs font-medium">{t("add.tiers.recommended")}</span> : null}
              </span>
              <span className="flex shrink-0 flex-col items-end text-sm font-semibold">
                {code.applied ? <s className="text-muted-foreground text-xs font-normal">{addPrice(o.total_cents)}</s> : null}
                {addPrice(code.charge(o.total_cents))}
              </span>
            </button>
          );
        })}
      </div>
      <AddCodeField code={code} disabled={disabled} />
      <p className="text-muted-foreground text-xs">{t("add.tiers.noControl")}</p>
      {noRefund ? <p className="text-muted-foreground text-xs">{noRefund}</p> : null}
    </div>
  );
}
