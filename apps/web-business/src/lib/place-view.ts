import { cache } from "react";
import { getPlaceAndRole } from "@/components/place-manage/actions";
import type { OnboardingState } from "@/lib/onboarding";

// One request-cached read feeds every place route (the layout and the tab
// page each ask; one EF call happens). Null only when business-place-get
// refuses (not yours, unknown, not an id), and the layout answers notFound();
// a failed read throws to (console)/error.tsx, which offers Try again.
export const getManagePlace = cache(async (placeId: string) => {
  const r = await getPlaceAndRole(placeId);
  if (r.ok) return r.data;
  if (r.status === 400 || r.status === 403 || r.status === 404) return null;
  throw new Error(`business-place-get: ${r.error}`);
});

/** What business-place-get says about Stripe: `canSell` is `onboarding.stripe_ready`. */
export type StripeView = { canSell: boolean | null; onboarding: OnboardingState };

/**
 * The place's Stripe state AFTER business-payments-get (MESITA-5597 on
 * Onboard; one helper for Offers too since MESITA-5661).
 * business-place-get reads the STORED Stripe snapshot, and only
 * business-payments-get refreshes it from Stripe. The layout's read starts
 * before that refresh, so right after Stripe's setup (before its webhook
 * lands) it can still say "not ready" while the fresh account charges. Then,
 * and only then, the place is asked once more, after the refresh: the locks
 * and the Connect Stripe dot are right on this load, not on a reload the
 * owner has to think of. `charges` is the fresh account's `charges_enabled`.
 * A failed second read keeps the first answer.
 */
export async function stripeViewAfterRefresh(placeId: string, stored: StripeView, charges: boolean): Promise<StripeView> {
  if (!charges || stored.onboarding.stripe_ready === true) return stored;
  const again = await getPlaceAndRole(placeId).catch(() => null);
  return again?.ok ? { canSell: again.data.canSell, onboarding: again.data.onboarding } : stored;
}
