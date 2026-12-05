import { getPlacePayments } from "@/lib/business-api";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { ShellStripeReady } from "@/lib/shell-place";
import { Card } from "@/components/shell/Page";
import { PaymentsPanel } from "./PaymentsPanel";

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
export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }] = await Promise.all([params, searchParams]);
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  return (
    // NOT THAT WIDE (Pato, 2026-11-23, MESITA-4756): one centred column.
    <div className="flex flex-col gap-4 pb-8">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {payments.ok ? (
        <PaymentsPanel placeId={id} initial={payments.data} back={stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null} />
      ) : (
        <Card>
          <p className="font-semibold">Offers didn&apos;t load.</p>
          <p className="text-muted-foreground mt-1 text-sm">{payments.error}</p>
        </Card>
      )}
    </div>
  );
}
