"use client";

import { useEffect, useState } from "react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Spinner } from "@/components/shared";
import { Panel } from "@/components/shared/Panel";
import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerOnboardingStart,
  type PartnerPurchase,
  type PartnerStripeStatus,
} from "@/lib/api/partners";
import { href } from "@/lib/routes/href";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// ME › PARTNERS › PAYOUTS (moved from the old console's Stripe entry,
// MESITA-5772 → MESITA-6280). Where the partner's Stripe account stands (Not
// started, Setting up, Ready) and one button into Stripe's hosted onboarding
// (consumer-partner-onboarding-start), which returns to /me/partners with
// ?stripe=return or ?stripe=refresh. The page reads the status on every
// load, so the marker is only dropped from the address. While commissions
// wait and Stripe is not ready, one line says how much waits, per currency.

const STATUS_KEY: Record<PartnerStripeStatus, string> = {
  none: "mePartners.stripeNone",
  onboarding: "mePartners.stripeOnboarding",
  ready: "mePartners.stripeReady",
};

const STATUS_TONE: Record<PartnerStripeStatus, string> = {
  none: "bg-muted text-muted-foreground",
  onboarding: "bg-amber-100 text-amber-800",
  ready: "bg-green-100 text-green-800",
};

/** The commissions still pending, one sum per currency, in the order each
 *  currency first appears. Pure. */
export function waitingTotals(
  purchases: Pick<PartnerPurchase, "commission_cents" | "currency" | "status">[],
): { currency: string; cents: number }[] {
  const totals = new Map<string, number>();
  for (const p of purchases) {
    if (p.status !== "pending") continue;
    const currency = p.currency.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + p.commission_cents);
  }
  return [...totals].filter(([, cents]) => cents > 0).map(([currency, cents]) => ({ currency, cents }));
}

export function StripePanel({
  status,
  purchases,
}: {
  status: PartnerStripeStatus;
  /** The purchases list once read, for the waiting line; null until then. */
  purchases: PartnerPurchase[] | null;
}) {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Back from Stripe: the standing read already asked Stripe; drop the
    // marker so a reload is a plain visit.
    const url = new URL(window.location.href);
    if (url.searchParams.has("stripe")) {
      url.searchParams.delete("stripe");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
    }
  }, []);

  const start = async () => {
    setPending(true);
    setError(null);
    try {
      const { url } = await apiPartnerOnboardingStart(
        getSupabase(),
        `${window.location.origin}${href("mePartners")}`,
      );
      window.location.assign(url);
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      setError(
        t(
          code === "partner_deactivated"
            ? "mePartners.deactivated"
            : code === "no_profile"
              ? "mePartners.noProfile"
              : code === "stripe_off"
                ? "mePartners.stripeOff"
                : code === "stripe"
                  ? "mePartners.stripeFailed"
                  : "mePartners.connectFailed",
        ),
      );
      setPending(false);
    }
  };

  const waiting = status === "ready" || !purchases ? [] : waitingTotals(purchases);

  return (
    <Panel
      title={t("mePartners.payoutsTitle")}
      action={
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", STATUS_TONE[status])}>
          {t(STATUS_KEY[status])}
        </span>
      }
      data-partners-stripe
    >
      <div className="px-4 pt-1 pb-4">
        <p className="text-muted-foreground text-sm">
          {status === "ready" ? t("mePartners.stripeReadyBody") : t("mePartners.stripeBody")}
        </p>
        {waiting.length > 0 ? (
          <p className="text-foreground mt-3 text-sm font-semibold" data-partners-waiting>
            {t("mePartners.waiting", {
              amount: waiting.map((w) => moneyLabel(w.cents, w.currency)).join(" · "),
            })}
          </p>
        ) : null}
        {status !== "ready" ? (
          <button
            type="button"
            onClick={() => void start()}
            disabled={pending}
            className="bg-foreground text-paper mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98] disabled:opacity-60"
          >
            {pending ? <Spinner size="sm" className="border-paper/40 border-t-paper" /> : null}
            {status === "none" ? t("mePartners.connect") : t("mePartners.continueStripe")}
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive mt-3 text-sm">
            {error}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}
