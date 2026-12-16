"use client";

// The Stripe row (MESITA-5440): one component, so Payments' management view
// and its onboarding's first step draw the same row (MESITA-5597).
// The place's own Stripe account as Stripe last said it stands: the stage in
// the owner's words and one purple button, "Connect Stripe" until the account
// takes cards, "Open Stripe" after. The page that draws it owns the busy
// state and the error; `openStripe` is the one call behind the buttons.
// MESITA-7108: after a handover the new owner connects their own account or
// keeps this one; any owner can change it, and this one keeps taking payments
// until the new one is ready.

import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { placeTabHref, returnUrl, type PlaceTab } from "@/lib/routes";
import { confirmPaymentAccount, openPaymentDashboard, type PaymentAccount, startPaymentOnboarding, type StripeStage } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import type { Result } from "@/lib/api/core";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { ACCOUNT_ROW, ACTION, CONTROLS, LABEL, QUIET } from "./rows";

/** The Stripe Account's seven values, in the owner's words, each in the
 *  console's StatusBox (MESITA-6298: one pill style for every state). */
const STAGE: Record<StripeStage, { label: string; color: StatusColor }> = {
  none: { label: "Not connected", color: "grey" },
  onboarding: { label: "Onboarding", color: "amber" },
  in_review: { label: "In review", color: "amber" },
  connected: { label: "Connected", color: "green" },
  action_needed: { label: "Action needed", color: "amber" },
  payouts_paused: { label: "Payouts paused", color: "amber" },
  confirm: { label: "New owner", color: "amber" },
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

/** What a Stripe button does: open the dashboard, the account's own setup,
 *  another account's setup beside this one, or keep this one (MESITA-7108). */
export type StripeAct = "open" | "setup" | "replace" | "keep";
type Copy = { line: string; count?: number; button: string | null; act: StripeAct; second?: { label: string; act: StripeAct } };

/** The row's line as a catalog key (`offers.*`, MESITA-5795) and its buttons. */
export function accountCopy(a: PaymentAccount): Copy {
  // MESITA-7108: a new account half set up comes first; while a new owner has
  // not confirmed the old one, that one can still be kept.
  const unfinished = !!a.pending;
  switch (a.state) {
    case "confirm":
      // An account the former owner never finished is theirs to finish: there
      // is nothing to keep.
      return {
        line: unfinished ? "offers.stripePending" : a.details_submitted ? "offers.stripeNewOwner" : "offers.stripeNewOwnerOnly",
        button: unfinished ? "Continue setup" : "Connect my Stripe",
        act: "replace",
        second: a.details_submitted ? { label: "Keep this account", act: "keep" } : undefined,
      };
    case "none":
      // A test account once payments run live (MESITA-6246): say why it
      // stopped counting; Connect Stripe makes the live one.
      return { line: a.other_mode ? "offers.stripeOtherMode" : "offers.stripeNone", button: "Connect Stripe", act: "setup" };
    case "onboarding":
      return { line: "offers.stripeOnboarding", button: "Continue setup", act: "setup" };
    case "restricted":
      return {
        line: a.requirements_due > 0 ? "offers.stripeNeeds" : "offers.stripeReviewing",
        count: a.requirements_due,
        button: "Finish setup",
        act: "setup",
        second: { label: unfinished ? "Continue new setup" : "Change account", act: "replace" },
      };
    case "ready":
      return {
        line: unfinished ? "offers.stripePendingReady" : a.payouts_enabled ? "offers.stripePayoutsOn" : "offers.stripePayoutsPending",
        button: "Open Stripe",
        act: "open",
        second: { label: unfinished ? "Continue new setup" : "Change account", act: "replace" },
      };
    default:
      // A state this build does not know yet (MESITA-6029): the onboarding
      // copy, never a crash.
      return { line: "offers.stripeOnboarding", button: "Continue setup", act: "setup" };
  }
}

/** The question a button asks first, as a catalog key, or null. */
export function stripeAsks(account: PaymentAccount, act: StripeAct): string | null {
  if (act === "keep") return "offers.stripeKeepConfirm";
  return act === "replace" && account.state !== "confirm" && !account.pending ? "offers.stripeChangeConfirm" : null;
}

/** The one call behind a Stripe button. Setup comes back to `backTo`
 *  (`?stripe=return`, or `refresh` when the link expired); the caller sends
 *  the browser to the answered URL, or reads the page again when there is
 *  none (the account was kept). */
export async function openStripe(placeId: string, act: StripeAct, backTo: PlaceTab): Promise<Result<{ url: string | null }>> {
  if (act === "keep") {
    const r = await attempt(confirmPaymentAccount(placeId));
    return r.ok ? { ok: true, data: { url: null } } : r;
  }
  return attempt(act === "open" ? openPaymentDashboard(placeId) : startPaymentOnboarding(placeId, returnUrl(placeTabHref(placeId, backTo)), act === "replace"));
}

export function StripeRow({
  account,
  opening,
  disabled,
  onAct,
}: {
  account: PaymentAccount;
  /** This row's own request is in flight. */
  opening: boolean;
  /** Not the owner, or the page is busy with something else. */
  disabled: boolean;
  onAct: (act: StripeAct) => void;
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
        {copy.second ? (
          <button type="button" className={cn(ACTION, QUIET)} disabled={disabled} onClick={() => copy.second && onAct(copy.second.act)} data-stripe-second>
            {copy.second.label}
          </button>
        ) : null}
        {copy.button ? (
          // Stripe's purple in every state (Pato, 2026-11-24, MESITA-4885).
          <button
            type="button"
            className={cn(ACTION, "bg-[#635BFF] text-white hover:bg-[#5249e6] hover:opacity-100")}
            disabled={disabled}
            onClick={() => onAct(copy.act)}
          >
            {opening ? "Opening…" : copy.button}
            {ready && !opening ? <ArrowSquareOutIcon size={16} weight="bold" aria-hidden /> : null}
          </button>
        ) : null}
      </div>
    </div>
  );
}
