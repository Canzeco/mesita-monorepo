import { notFound, redirect } from "next/navigation";
import { getPlacePayments } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { onboardGateHref, placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import { LoadFailed } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { OnboardPanel } from "./OnboardPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Onboard" };

// The Onboard page (MESITA-5597, Genesis A1): a place sells credits only after
// Stripe Connect, a signed Credit Account and an approved credit line, in that
// order; the owner sees the three steps on one screen.
// BEHIND `genesis_onboard`: the server's flag (business-identity-get). Off,
// this address lands on Offers and the menu has no row for it (MESITA-6029:
// not a 404, whose page forgets the place in the side menu).
// Two reads, both already made for the place: the onboarding state
// (business-place-get, the layout's request-cached read) says which steps are
// locked; business-payments-get (the Offers and Credit read) fills the rows.
// The first is asked once more only when the two disagree about Stripe.
// THE GATE (MESITA-5683): once the place is onboarded (placeOnboarded: its
// first credit line was approved; one-way since MESITA-5865) this address
// lands on Offers, and the menu lists Offers and Credit in its place. An
// unread step counts as done, so it lands on Offers too: a failed read never
// keeps an owner from them.
export default async function OnboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }, on, t] = await Promise.all([params, searchParams, flagOn("genesis_onboard"), getServerT()]);
  if (!on) redirect(onboardGateHref(id, "payments", stripe));
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  if (!manage) notFound();
  // Asked again after the Stripe refresh when the two reads disagree
  // (stripeViewAfterRefresh): step 2 opens and the menu's Connect Stripe dot
  // goes on this load.
  const { canSell, onboarding } = await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled);
  if (placeOnboarded(onboarding)) redirect(onboardGateHref(id, "payments", stripe));
  return (
    <div className="flex flex-col gap-4 pb-8">
      {canSell === true ? <ShellStripeReady id={id} /> : null}
      <ShellOnboarded id={id} onboarded={false} />
      {payments.ok ? (
        <OnboardPanel
          placeId={id}
          onboarding={onboarding}
          initial={payments.data}
          back={stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null}
          decision={manage.creditDecision}
        />
      ) : (
        <LoadFailed title={t("onboard.loadFailed")} hint={t("onboard.loadFailedHint")} message={payments.error} retryHref={placeTabHref(id, "onboard")} />
      )}
    </div>
  );
}
