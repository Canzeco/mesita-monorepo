import { redirect } from "next/navigation";
import { getPlacePayments } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { onboardGateHref, placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import Link from "next/link";
import { Card } from "@/components/shell/Page";
import { cn } from "@/lib/utils";
import { PaymentsPanel } from "./PaymentsPanel";
import { ACTION, QUIET } from "./rows";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offers" };

// The money guests pay a place (MESITA-3296, Pato: "connect the Stripe account
// with the Sandbox for the moment"): the place's Stripe account, then the
// boxes Credits Account · Stripe Account · Visit Checkout · Prepaid Vouchers
// (Instagram Stories removed, MESITA-4766). Mesita never bills a place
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
  const [{ id }, { stripe }, gate] = await Promise.all([params, searchParams, flagOn("genesis_onboard")]);
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = stripeView ? placeOnboarded(stripeView.onboarding) : null;
  if (gate && onboarded === false) redirect(onboardGateHref(id, "onboard", stripe));
  return (
    // NOT THAT WIDE (Pato, 2026-11-23, MESITA-4756): one centred column.
    <div className="flex flex-col gap-4 pb-8">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {payments.ok ? (
        <PaymentsPanel placeId={id} initial={payments.data} back={stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null} />
      ) : (
        // A failed read (MESITA-5795): the destructive card of the kit's error
        // state, the server's sentence and one way back.
        <Card className="border-destructive/40 bg-destructive/5">
          <p className="text-destructive font-semibold" role="alert">
            Offers didn&apos;t load.
          </p>
          <p className="text-muted-foreground mt-1 text-sm">{payments.error}</p>
          <Link href={placeTabHref(id, "payments")} className={cn(ACTION, QUIET, "mt-4")}>
            Try again
          </Link>
        </Card>
      )}
    </div>
  );
}
