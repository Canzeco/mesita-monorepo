"use client";

// The reserve flow's hidden fourth step (MESITA-4393, Pato: "if reservations
// missing, actually offer the subscription in a fourth hidden subpage"). Not
// in the step bar (it still reads 3 of 3); the form shows it in place of the
// step's body when the guest has none left and Mesita One (the guest plan,
// named Mesita Pro before MESITA-5167) would unblock them.
//
//   You've used your 3 reservations this month.
//   More on Dec 1.
//   [ Mesita One card · Upgrade to Mesita One · Billed monthly in USD · Cancel anytime ]
//   Not now
//
// While a payment is still processing, Upgrade is hidden and Try again is
// the only action, so a second Checkout is never offered. Errors use the
// form's footer error line. Removing guest Pro later: this file, ProOffer,
// plan-perks and the form's one conditional render.

import { Loader2 } from "lucide-react";

import { ProOffer, UpgradeAction } from "@/components/consumer/me/ProOffer";
import type { GuestPlanView } from "@/lib/api/plan";
import { resetDay } from "@/lib/reset-day";
import { useT } from "@/i18n/useT";

export function ReserveProStep({
  view,
  busy,
  pending,
  checkFailed,
  retrying,
  onUpgrade,
  onRetry,
  onNotNow,
}: {
  view: GuestPlanView | null;
  busy: boolean;
  /** Stripe has not settled the payment yet. */
  pending: boolean;
  /** The payment could not be read back. */
  checkFailed: boolean;
  /** A Try again check is out. */
  retrying: boolean;
  onUpgrade: () => void;
  onRetry: () => void;
  onNotNow: () => void;
}) {
  const t = useT();
  const checking = pending || checkFailed;
  return (
    <div className="flex flex-col gap-4" data-reserve-pro-step="">
      <div>
        <p className="text-base text-foreground font-semibold">
          {view
            ? t("bookings.reserve.usedCap", { cap: view.cap })
            : t("bookings.reserve.usedAll")}
        </p>
        <p className="text-muted-foreground text-base mt-0.5">
          {t("bookings.reserve.moreOn", { date: resetDay() })}
        </p>
      </div>
      <ProOffer current={false}>
        {checking ? (
          <p className="text-muted-foreground text-base" aria-live="polite">
            {pending
              ? t("bookings.reserve.paymentProcessing")
              : t("bookings.reserve.paymentNotChecked")}{" "}
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="text-foreground -my-3 inline-flex min-h-11 items-center gap-1.5 font-semibold underline disabled:no-underline disabled:opacity-60"
            >
              {retrying && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {retrying ? "Checking…" : "Try again"}
            </button>
          </p>
        ) : (
          <UpgradeAction onUpgrade={onUpgrade} busy={busy} />
        )}
      </ProOffer>
      {!checking && (
        <button
          type="button"
          onClick={onNotNow}
          className="text-muted-foreground text-base mx-auto inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline"
        >
          Not now
        </button>
      )}
    </div>
  );
}
