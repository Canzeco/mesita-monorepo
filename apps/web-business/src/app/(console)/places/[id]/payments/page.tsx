import { getPlacePayments } from "@/lib/api/payments";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import { LoadFailed } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { PaymentsPanel } from "./PaymentsPanel";
import { OnboardingView } from "./OnboardingView";
import { CommerceEnded } from "./CommerceEnded";
import { TerminateCommerce } from "./TerminateCommerce";
import { CreditDecisionNotice } from "./CreditDecisionNotice";

export const dynamic = "force-dynamic";
export const metadata = { title: "Commerce" };

// Payments (MESITA-6275, Pato 2026-12-06: "Merge Offers and Credit into one
// page called Payments"). Mesita never bills a place (MESITA-5423).
// Configuration only (MESITA-3596): the owner's money and its log are
// Activity's.
// TWO VIEWS (MESITA-6353, Pato 2026-12-08): a place that is not onboarded
// sells no vouchers, so it sees only the steps that get it there
// (./OnboardingView, which replaced the Onboard page); an onboarded place
// sees only the management view (./PaymentsPanel). "Onboarded" is the code's
// one rule, placeOnboarded: the place has held an approved credit line, which
// needs Stripe charging and the Credit Account signed first. Without a line
// the vouchers stay paused (`no_line`), so Stripe and a signature alone sell
// nothing. One-way (MESITA-5865); an unread step counts as onboarded, so a
// failed read never hides the switches. The view is chosen here, on every
// read: the steps call router.refresh() when the line is approved, and the
// page swaps views without a reload.
// The account drawn here is fresh from Stripe (business-payments-get). The
// menu's Connect Stripe dot comes from the layout's older read, so when the
// two disagree the place is asked once more (MESITA-5661) and the dot goes on
// this load; `getManagePlace` is the layout's request-cached read, no new call.
export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }, t] = await Promise.all([params, searchParams, getServerT()]);
  const [manage, payments, bids] = await Promise.all([getManagePlace(id), getPlacePayments(id), flagOn("bids")]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = stripeView ? placeOnboarded(stripeView.onboarding) : null;
  const back = stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null;
  return (
    // One full-width column (MESITA-6298).
    <div className="flex flex-col gap-4 sm:gap-6">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {manage?.creditDecision ? <CreditDecisionNotice placeId={id} decision={manage.creditDecision} /> : null}
      {!payments.ok ? (
        // A failed read: the kit's LoadFailed (MESITA-5795).
        <LoadFailed title={t("offers.loadError")} message={payments.error} retryHref={placeTabHref(id, "payments")} />
      ) : payments.data.commerce && payments.data.commerce.status !== "open" ? (
        // MESITA-7124: the account ended; its debt is paid here, and nothing else
        // works until the next one.
        <CommerceEnded placeId={id} account={payments.data.commerce} timezone={payments.data.timezone} />
      ) : onboarded === false && stripeView ? (
        <OnboardingView placeId={id} onboarding={stripeView.onboarding} initial={payments.data} back={back} />
      ) : (
        // MESITA-6713: Switches, Analytics, Accounts (./PaymentsPanel).
        <PaymentsPanel placeId={id} initial={payments.data} back={back} bids={bids} />
      )}
      {payments.ok && payments.data.commerce?.can_terminate ? <TerminateCommerce placeId={id} /> : null}
    </div>
  );
}
