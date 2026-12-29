import { getPlacePayments } from "@/lib/api/payments";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { redirect } from "next/navigation";
import { commerceHref, commerceLanding, type CommerceView as View, placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import { HideSubPages } from "@/lib/sub-pages-hidden";
import { SetUpPaymentsPanel } from "@/components/shell/PaymentsLock";
import { LoadFailed } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { PaymentsPanel } from "./PaymentsPanel";
import { GooglePanel } from "./GooglePanel";
import { OnboardingView } from "./OnboardingView";
import { CommerceEnded } from "./CommerceEnded";
import { CommerceRefunds } from "./CommerceRefunds";
import { CreditBar } from "./CreditBar";
import { SpecialBar } from "./SpecialBar";
import { SetupPanel } from "./SetupPanel";
import { CreditDecisionNotice } from "./CreditDecisionNotice";

// Commerce (MESITA-7111; its address and code keep the name payments). Mesita
// never bills a place (MESITA-5423). Configuration only (MESITA-3596): the
// owner's money and its log are Activity's.
// TWO PILLS, Account and Sell (MESITA-7260; Payments until MESITA-7557, Pato 2026-12-17: "think of
// better names and better divisions… keep it clean"). Each has its address, drawn here by `view`:
//   setup      Account: the four steps (./OnboardingView) until the place is
//              onboarded, then the accounts they opened (./SetupPanel)
//   manage     Sell: what guests can buy (./PaymentsPanel); until the place is
//              onboarded, a padlock and "Activate Payments first"
//   google     Google (MESITA-7684): the Offer the place posts on its Google
//              profile and the opens it brought (./GooglePanel); the same
//              padlock as Sell until the place is onboarded; no balance bar
// The menu's Prepaid holds manage (its chip reads Vouchers) and google; setup
// is Business's (MESITA-8091, MESITA-8112).
// Ending the account is Settings › Place's (MESITA-7751).
// `/payments` alone has no view: it opens the one the place needs now
// (commerceLanding), so the steps still swap to the switches when the owner
// accepts a line. An ended account is one page at every address
// (./CommerceEnded), with no menu.
// "Onboarded" is the code's one rule, placeOnboarded: the place has held an
// live balance limit. One-way (MESITA-5865); an unread step counts as
// onboarded, so a failed read never hides the switches.
// The account drawn here is fresh from Stripe (business-payments-get). The
// menu's Connect Stripe dot comes from the layout's older read, so when the
// two disagree the place is asked once more (MESITA-5661) and the dot goes on
// this load; `getManagePlace` is the layout's request-cached read, no new call.
export async function CommercePage({ id, view: asked, stripe }: { id: string; view?: View; stripe?: string }) {
  const [t, manage, payments, bids] = await Promise.all([getServerT(), getManagePlace(id), getPlacePayments(id), flagOn("bids")]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = stripeView ? placeOnboarded(stripeView.onboarding) : null;
  const back = stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null;
  const inSteps = onboarded === false && stripeView !== null;
  const view = asked ?? commerceLanding(!inSteps, back !== null);
  const ended = payments.ok && payments.data.commerce && payments.data.commerce.status !== "open" ? payments.data.commerce : null;
  // MESITA-8091: what the place sells is the menu's Prepaid, at `manage`. An
  // address with no view that lands there moves to it, so the menu and the
  // header read the page from its address. An ended account stays one page.
  if (asked === undefined && view === "manage" && !ended) redirect(commerceHref(id, "manage"));
  return (
    // One full-width column (MESITA-6298).
    <div className="flex flex-col gap-4 sm:gap-6">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {/* An ended account is one page: the header drops its bar (MESITA-7676). */}
      {ended ? <HideSubPages /> : null}
      {/* MESITA-7239: what is left to sell, over both Account and Sell. */}
      {payments.ok && !ended && view !== "google" ? <CreditBar placeId={id} payments={payments.data} t={t} /> : null}
      {/* MESITA-7726: the second capacity box, only when the server sent `special`. */}
      {payments.ok && payments.data.special && !ended && view !== "google" ? <SpecialBar placeId={id} special={payments.data.special} t={t} /> : null}
      {manage?.creditDecision ? <CreditDecisionNotice placeId={id} decision={manage.creditDecision} /> : null}
      {payments.ok && payments.data.special?.decision ? <CreditDecisionNotice placeId={id} decision={payments.data.special.decision} special /> : null}
      {!payments.ok ? (
        // A failed read: the kit's LoadFailed (MESITA-5795).
        <LoadFailed title={t("offers.loadError")} message={payments.error} retryHref={placeTabHref(id, "payments")} />
      ) : ended ? (
        // MESITA-7124: the account ended; its debt is paid here, and nothing else
        // works until the next one.
        <>
          <CommerceEnded placeId={id} account={ended} timezone={payments.data.timezone} />
          {/* MESITA-8053: each guest's refund, for the owner; nothing to press. */}
          {ended.refunds?.rows.length ? <CommerceRefunds refunds={ended.refunds} /> : null}
        </>
      ) : inSteps ? (
        view === "setup" ? (
          <OnboardingView placeId={id} onboarding={stripeView.onboarding} initial={payments.data} back={back} />
        ) : (
          <SetUpPaymentsPanel placeId={id} body={t(view === "google" ? "commerce.google.lockedBody" : "offers.lockedBody")} />
        )
      ) : view === "google" ? (
        <GooglePanel placeId={id} google={payments.data.google} timezone={payments.data.timezone} />
      ) : view === "setup" ? (
        <SetupPanel placeId={id} initial={payments.data} back={back} />
      ) : (
        <PaymentsPanel placeId={id} initial={payments.data} bids={bids} />
      )}
    </div>
  );
}
