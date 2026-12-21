"use client";

// The owner pays what the ended Commerce account owes (MESITA-7128): the
// card fee on its own line, the total, and one button to Stripe's page. The
// server works out every amount again when the button is pressed.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useLanguage, useT } from "@/i18n/useT";
import { startDebtPayment } from "@/lib/api/commerce";
import { attempt } from "@/lib/attempt";
import type { CommerceDebt } from "@/lib/commerce-account";
import { placeTabHref, returnUrl } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { ACTION } from "./rows";

type Quote = NonNullable<CommerceDebt["quote"]>;

export function PayDebt({ placeId, accountId, currency, quote }: { placeId: string; accountId: string; currency: string; quote: Quote }) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    const r = await attempt(startDebtPayment(placeId, accountId, returnUrl(placeTabHref(placeId, "payments")), language));
    if (r.ok) return window.location.assign(r.data.url);
    setBusy(false);
    setError(r.error || t("commerce.payFailed"));
    // What changed (paid already, another amount) is on the page after this.
    if (r.code) router.refresh();
  }

  const rows = [
    { label: t("commerce.fee"), cents: quote.fee_cents },
    ...(quote.late_cents > 0 ? [{ label: t("commerce.late"), cents: quote.late_cents }] : []),
    { label: t("commerce.total"), cents: quote.total_cents, total: true },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="border-border border-t text-ds-subhead">
        {rows.map((r) => (
          <div key={r.label} className={`border-border flex min-h-11 items-center justify-between gap-4 border-b ${"total" in r ? "font-semibold" : ""}`}>
            <dt className={"total" in r ? "" : "text-muted-foreground"}>{r.label}</dt>
            <dd className="tabular-nums">{moneyLabel(r.cents, currency)}</dd>
          </div>
        ))}
      </dl>
      {error ? <p className="text-destructive text-ds-subhead" role="alert">{error}</p> : null}
      <button type="button" className={cn(ACTION, "h-11 w-full justify-center sm:w-auto sm:self-start")} disabled={busy} onClick={() => void pay()} data-commerce-pay>
        {busy ? t("commerce.opening") : t("commerce.pay", { amount: moneyLabel(quote.total_cents, currency) })}
      </button>
    </div>
  );
}
