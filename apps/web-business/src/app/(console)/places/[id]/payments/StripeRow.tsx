"use client";

// The Stripe row (MESITA-5440: Stripe's own card on Offers; one component
// since MESITA-5597, so Offers and Onboard's first step draw the same row).
// The place's own Stripe account as Stripe last said it stands: the stage in
// the owner's words and one purple button, "Connect Stripe" until the account
// takes cards, "Open Stripe" after. The page that draws it owns the busy
// state and the error; `openStripe` is the one call behind the button.

import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { placeTabHref, returnUrl, type PlaceTab } from "@/lib/routes";
import { openPaymentDashboard, type PaymentAccount, startPaymentOnboarding, type StripeStage } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { ACCOUNT_ROW, ACTION, CONTROLS, LABEL } from "./rows";

/** The Stripe Account's seven values, in the owner's words, each in the
 *  console's StatusBox (MESITA-6298: one pill style for every state). */
const STAGE: Record<StripeStage, { label: string; color: StatusColor }> = {
  none: { label: "Not connected", color: "grey" },
  onboarding: { label: "Onboarding", color: "amber" },
  in_review: { label: "In review", color: "amber" },
  connected: { label: "Connected", color: "green" },
  action_needed: { label: "Action needed", color: "amber" },
  payouts_paused: { label: "Payouts paused", color: "amber" },
  restricted: { label: "Restricted", color: "red" },
};

/** The account's country in the console's language (MESITA-5955): Stripe's
 *  two-letter code read by the runtime, "Mexico" / "México" / "México"; the
 *  bare code when the runtime cannot name it. */
function countryName(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([dateLocale(language)], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** The row's line as a catalog key (`offers.*`, MESITA-5795) and its button. */
export function accountCopy(a: PaymentAccount): { line: string; count?: number; button: string | null; open: boolean } {
  switch (a.state) {
    case "none":
      // A test account once payments run live (MESITA-6246): say why it
      // stopped counting; Connect Stripe makes the live one.
      return { line: a.other_mode ? "offers.stripeOtherMode" : "offers.stripeNone", button: "Connect Stripe", open: false };
    case "onboarding":
      return { line: "offers.stripeOnboarding", button: "Continue setup", open: false };
    case "restricted":
      return {
        line: a.requirements_due > 0 ? "offers.stripeNeeds" : "offers.stripeReviewing",
        count: a.requirements_due,
        button: "Finish setup",
        open: false,
      };
    case "ready":
      return { line: a.payouts_enabled ? "offers.stripePayoutsOn" : "offers.stripePayoutsPending", button: "Open Stripe", open: true };
    default:
      // A state this build does not know yet (MESITA-6029): the onboarding
      // copy, never a crash.
      return { line: "offers.stripeOnboarding", button: "Continue setup", open: false };
  }
}

/** Stripe's dashboard for a ready account, its hosted setup otherwise; the
 *  setup comes back to `backTo` (`?stripe=return`, or `refresh` when the link
 *  expired). The caller sends the browser to the answered URL. */
export function openStripe(placeId: string, account: PaymentAccount, backTo: PlaceTab) {
  return attempt(
    accountCopy(account).open ? openPaymentDashboard(placeId) : startPaymentOnboarding(placeId, returnUrl(placeTabHref(placeId, backTo))),
  );
}


export function StripeRow({
  account,
  opening,
  disabled,
  onOpen,
}: {
  account: PaymentAccount;
  /** This row's own request is in flight. */
  opening: boolean;
  /** Not the owner, or the page is busy with something else. */
  disabled: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const copy = accountCopy(account);
  const text = t(copy.line, { count: copy.count });
  const ready = account.state === "ready";
  const stage: StripeStage = account.stage ?? (ready ? "connected" : account.state === "none" ? "none" : "onboarding");
  return (
    <div className={ACCOUNT_ROW} data-place-state="stripe">
      <span className={LABEL}>Stripe account</span>
      <p className="min-w-0">
        {ready
          ? [account.country ? countryName(account.country, language) : null, text].filter(Boolean).join(" · ")
          : text}
      </p>
      <div className={CONTROLS}>
        <span data-stripe-stage={stage}>
          <StatusBox label={(STAGE[stage] ?? STAGE.onboarding).label} color={(STAGE[stage] ?? STAGE.onboarding).color} />
        </span>
        {copy.button ? (
          // Stripe's purple in every state (Pato, 2026-11-24, MESITA-4885).
          <button
            type="button"
            className={cn(ACTION, "bg-[#635BFF] text-white hover:bg-[#5249e6] hover:opacity-100")}
            disabled={disabled}
            onClick={onOpen}
          >
            {opening ? "Opening…" : copy.button}
            {ready && !opening ? <ArrowSquareOutIcon size={16} weight="bold" aria-hidden /> : null}
          </button>
        ) : null}
      </div>
    </div>
  );
}
