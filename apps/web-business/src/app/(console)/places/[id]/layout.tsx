// One place in the Business app (MESITA-3103). This file is the seam: it
// asks the server for the place ONCE (business-place-get, which lets in
// whoever runs the place and Mesita staff, and 404s everyone else), mounts
// the editor's shell, and names the place in the side menu. The side menu is
// the place's only navigation (MESITA-3136: no tab row); Profile carries
// the Preview button.
import { notFound } from "next/navigation";
import { flagOn } from "@/lib/identity";
import { onboardGateUnread, placeOnboarded } from "@/lib/onboarding";
import { getManagePlace } from "@/lib/place-view";
import { PlaceManageShell } from "@/components/place-manage/PlaceManageShell";
import { PlaceScroll } from "@/components/place-manage/PlaceScroll";
import { PlaceTabTitle } from "@/components/shell/PlaceTabTitle";
import { PreviewButton } from "@/components/place-manage/PreviewButton";
import { ShellPlaceName } from "@/lib/shell-place";
import { EnrichingTag } from "@/components/place-manage/GenerateSteps";
import { enrichmentView } from "@/lib/place-enriched";
import { PlaceLive } from "@/lib/realtime/place-channel";
import { PaymentsLock } from "@/components/shell/PaymentsLock";

export const dynamic = "force-dynamic";

export default async function PlaceLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const { id } = await params;
  const [manage, gate, live] = await Promise.all([getManagePlace(id), flagOn("genesis_onboard"), flagOn("realtime")]);
  if (!manage) notFound();
  // MESITA-5683: a step the server could not read never hides Offers and
  // Credit (placeOnboarded); it is said here, once per load.
  if (gate && onboardGateUnread(manage.onboarding)) {
    console.error("[business] onboarding state unread; Offers and Credit stay open:", { place: id, onboarding: manage.onboarding });
  }

  return (
    <PlaceManageShell placeId={id} initialPlace={manage.place} initialProfile={manage.profile}>
      <ShellPlaceName
        id={id}
        name={manage.place.name ?? null}
        photo={manage.place.profile_photo ?? manage.place.photos?.[0] ?? null}
        connectStripe={manage.canSell === false}
        // MESITA-5683: with `genesis_onboard` on, the menu lists Onboard in
        // place of Offers and Credit until this says yes; it wins over the
        // console layout's answer from the place list (MESITA-5865).
        onboarded={placeOnboarded(manage.onboarding)}
        // MESITA-5737: a dot on Credit (or Onboard) until a decision on a
        // credit line request is read.
        creditDecisionLine={manage.creditDecision?.line_id ?? null}
        creditDecision={manage.creditDecision?.decision ?? null}
        // MESITA-6729: the money pages lock until Stripe charges and the
        // Credit Account is signed (paymentsOn).
        stripeReady={manage.onboarding.stripe_ready}
        accountSigned={manage.onboarding.credit_account_signed}
      />
      {/* Mesita is filling in the profile (MESITA-3140). */}
      <PlaceTabTitle right={enrichmentView(manage.place).enriching ? <EnrichingTag /> : null} />
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <PreviewButton />
        {/* MESITA-5806: one Realtime channel for this place, while its pages are open. */}
        <PlaceLive placeId={id} on={live}>
          <PlaceScroll staff={manage.role === "superadmin"}>
            <PaymentsLock placeId={id}>{children}</PaymentsLock>
          </PlaceScroll>
        </PlaceLive>
      </div>
    </PlaceManageShell>
  );
}
