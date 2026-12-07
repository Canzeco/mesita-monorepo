import { redirect } from "next/navigation";
import { getPlacePayments } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { onboardGateHref, placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import { LoadFailed } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { PaymentsPanel } from "./PaymentsPanel";
import { CreditDecisionNotice } from "./CreditDecisionNotice";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments" };

// Payments (MESITA-6275, Pato 2026-12-06: "Merge Offers and Credit into one
// page called Payments"): the place's Stripe account, then Credit (the
// Agreement and the credit lines), Buy Credits and Pay Bill. /credits
// redirects here. Mesita's unread decision on a credit line request
// (MESITA-5737, the layout's `creditDecision`) is shown on top and marked read. Mesita never bills a place
// (MESITA-5423). Configuration
// only (MESITA-3596): the owner's money and its log are Operations › Money.
// The account drawn here is fresh from Stripe (business-payments-get). The
// menu's Connect Stripe dot comes from the layout's older read, so when the
// two disagree the place is asked once more (MESITA-5661) and the dot goes on
// this load; `getManagePlace` is the layout's request-cached read, no new call.
// THE GATE (MESITA-5683), only while `genesis_onboard` is on: a place that is
// not onboarded yet (placeOnboarded: no credit line approved yet) is sent to
// Onboard, from that same read after the Stripe refresh. One-way
// (MESITA-5865): a place that held a line stays here even after it ended, or
// after its Stripe account stopped charging. An unread step never sends
// anyone away.
export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }, gate, t] = await Promise.all([params, searchParams, flagOn("genesis_onboard"), getServerT()]);
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = stripeView ? placeOnboarded(stripeView.onboarding) : null;
  if (gate && onboarded === false) redirect(onboardGateHref(id, "onboard", stripe));
  return (
    // NOT THAT WIDE (Pato, 2026-11-23, MESITA-4756): one centred column.
    <div className="flex flex-col gap-4 pb-8">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {manage?.creditDecision ? <CreditDecisionNotice placeId={id} decision={manage.creditDecision} /> : null}
      {payments.ok ? (
        <PaymentsPanel placeId={id} initial={payments.data} back={stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null} />
      ) : (
        // A failed read (MESITA-5795; the kit's LoadFailed since MESITA-5811).
        <LoadFailed title={t("offers.loadError")} message={payments.error} retryHref={placeTabHref(id, "payments")} />
      )}
    </div>
  );
}
