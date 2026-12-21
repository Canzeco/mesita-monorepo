"use client";

// What Add and claim costs (MESITA-6478): the place, its price and a referral
// code off it (MESITA-6759). One thing is sold here; Premier is sold on its
// own (MESITA-7219). Paying grants no control of the place: the claim follows
// as always.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { AddTiers } from "@/lib/api/claim";
import { useLanguage, useT } from "@/i18n/useT";
import { AddCodeField, type AddCode } from "./AddCodeField";

/** "US$20": dollars, never a bare "$" (it reads as pesos). */
export const addPrice = (cents: number): string => moneyLabel(cents, "USD");

export function AddTierStep({ tiers, disabled, code }: { tiers: AddTiers; disabled: boolean; code: AddCode }) {
  const t = useT();
  const { language } = useLanguage();
  const noRefund = tiers.noRefund ? (language.startsWith("es") ? tiers.noRefund.es : tiers.noRefund.en) : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="border-border flex items-center gap-3 rounded-2xl border p-3">
        <span className="min-w-0 flex-1">
          <span className="block text-ds-subhead font-semibold">{t("add.tiers.name")}</span>
          <span className="text-muted-foreground block text-ds-caption-1">{t("add.tiers.line")}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end text-ds-subhead font-semibold">
          {code.applied ? <s className="text-muted-foreground text-ds-caption-1 font-normal">{addPrice(tiers.totalCents)}</s> : null}
          {addPrice(code.charge(tiers.totalCents))}
        </span>
      </div>
      <AddCodeField code={code} disabled={disabled} />
      <p className="text-muted-foreground text-ds-caption-1">{t("add.tiers.noControl")}</p>
      {noRefund ? <p className="text-muted-foreground text-ds-caption-1">{noRefund}</p> : null}
    </div>
  );
}
