"use client";

// The Stripe row (MESITA-5440: Stripe's own card on Offers; one component
// since MESITA-5597, so Offers and Onboard's first step draw the same row).
// The place's own Stripe account as Stripe last said it stands: the stage in
// the owner's words and one purple button, "Connect Stripe" until the account
// takes cards, "Open Stripe" after. The page that draws it owns the busy
// state and the error; `openStripe` is the one call behind the button.

import { ArrowSquareOutIcon, StripeLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { placeTabHref, returnUrl, type PlaceTab } from "@/lib/routes";
import { openPaymentDashboard, type PaymentAccount, startPaymentOnboarding, type StripeStage } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import { ACTION, CONTROLS, STACK, STACK_TEXT, VALUE } from "./rows";

/** The Stripe Account's seven values, in the owner's words. */
const STAGE_LABEL: Record<StripeStage, string> = {
  none: "Not connected",
  onboarding: "Onboarding",
  in_review: "In review",
  connected: "Connected",
  action_needed: "Action needed",
  payouts_paused: "Payouts paused",
  restricted: "Restricted",
};

const COUNTRY: Record<string, string> = {
  MX: "Mexico", US: "United States", CA: "Canada", GB: "United Kingdom", BR: "Brazil", JP: "Japan",
  ES: "Spain", FR: "France", DE: "Germany", IT: "Italy", NL: "Netherlands", PT: "Portugal", IE: "Ireland", BE: "Belgium", AT: "Austria",
};

/** The row's line as a catalog key (`offers.*`, MESITA-5795) and its button. */
function accountCopy(a: PaymentAccount): { line: string; count?: number; button: string | null; open: boolean } {
  switch (a.state) {
    case "none":
      return { line: "offers.stripeNone", button: "Connect Stripe", open: false };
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

/** Back from Stripe's setup and the account is not ready yet. Nothing polls:
 *  the line says what the owner does to see the answer (MESITA-5661). */
export const STRIPE_CHECKING = "Stripe is still checking your details. Reload this page in a moment.";

export function StripeRow({
  account,
  opening,
  disabled,
  onOpen,
  heading = true,
}: {
  /** False under a heading that already names the step (Onboard's step 1,
   *  MESITA-5661): the row is then a plain row, its name plain text. */
  heading?: boolean;
  account: PaymentAccount;
  /** This row's own request is in flight. */
  opening: boolean;
  /** Not the owner, or the page is busy with something else. */
  disabled: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const copy = accountCopy(account);
  const text = t(copy.line, { count: copy.count });
  const ready = account.state === "ready";
  const stage: StripeStage = account.stage ?? (ready ? "connected" : account.state === "none" ? "none" : "onboarding");
  const Row = heading ? "header" : "div";
  const Name = heading ? "h2" : "p";
  return (
    <Row className={cn("flex scroll-mt-24 items-center gap-4 px-5 py-4 text-sm sm:px-6", STACK)} data-place-state="stripe">
      <div className={cn("flex items-center gap-4", STACK_TEXT)}>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#635BFF] text-white">
          <StripeLogoIcon size={22} weight="bold" aria-hidden />
        </span>
        <div className="min-w-0">
          <Name className="font-sans text-base font-semibold tracking-[-0.015em]">Stripe</Name>
          <p className="text-muted-foreground sm:truncate">
            {ready
              ? [account.country ? COUNTRY[account.country] ?? account.country : null, text].filter(Boolean).join(" · ")
              : text}
          </p>
        </div>
      </div>
      <div className={CONTROLS}>
        <p className={cn(VALUE, !ready && "text-muted-foreground")}>{STAGE_LABEL[stage]}</p>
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
    </Row>
  );
}
