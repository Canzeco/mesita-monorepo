import { notFound } from "next/navigation";
import { getPlacePayments } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { getManagePlace } from "@/lib/place-view";
import { getPlaceAndRole } from "@/components/place-manage/actions";
import { Card } from "@/components/shell/Page";
import { OnboardPanel } from "./OnboardPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Onboard" };

// The Onboard page (MESITA-5597, Genesis A1): a place sells credits only after
// Stripe Connect, a signed Credit Account and an approved credit line, in that
// order; the owner sees the three steps on one screen.
// BEHIND `genesis_onboard`: the server's flag (business-identity-get). Off,
// this address is a 404 and the menu has no row for it.
// Two reads, both already made for the place: the onboarding state
// (business-place-get, the layout's request-cached read) says which steps are
// locked; business-payments-get (the Offers and Credit read) fills the rows.
// The first is asked once more only when the two disagree about Stripe.
export default async function OnboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }, on] = await Promise.all([params, searchParams, flagOn("genesis_onboard")]);
  if (!on) notFound();
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  if (!manage) notFound();
  // business-place-get reads the STORED Stripe snapshot, and only
  // business-payments-get refreshes it from Stripe. The layout's read starts
  // before that refresh, so right after Stripe's setup (before its webhook
  // lands) it can still say "not ready" while the fresh account charges. The
  // locks are then asked again, after the refresh, so step 2 opens on this
  // load and not on a reload the owner has to think of.
  let onboarding = manage.onboarding;
  if (payments.ok && payments.data.account.charges_enabled && onboarding.stripe_ready !== true) {
    const again = await getPlaceAndRole(id).catch(() => null);
    if (again?.ok) onboarding = again.data.onboarding;
  }
  return (
    <div className="flex flex-col gap-4 pb-8">
      {payments.ok ? (
        <OnboardPanel
          placeId={id}
          onboarding={onboarding}
          initial={payments.data}
          back={stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null}
        />
      ) : (
        <Card>
          <p className="font-semibold">Onboard didn&apos;t load.</p>
          <p className="text-muted-foreground mt-1 text-sm">{payments.error}</p>
        </Card>
      )}
    </div>
  );
}
