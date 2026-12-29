import { thisApp, type App } from "./other-app";

// WHAT EACH APP HAS (docs/mobile-app/two-apps.md, MESITA-8063). Mesita and
// Mesita Mini draw the same shared screens; where they differ, the screen asks
// one of these switches, never the app's name. A new app fills its own row:
// the Record does not compile without it.

type AppFeatures = {
  /** Bid Credits: sending one, its rows, its tickets. */
  bids: boolean;
  /** Any place on Mesita: Search, a place's own page, Saved, Add a place,
   *  Referrals, Share. Off: only the places the guest added themself. */
  discovery: boolean;
  /** THE ONE SWITCH THAT PUTS DISCOVERY BACK IN THE BAR
   *  (docs/mobile-app/mobile-discovery.md, MESITA-8122). On: Mesita's bar is
   *  Home · Search · Pay · Me and Pay lists every place. Off: the bar is
   *  Wallet · Buy · Pay · Me over the guest's own places, and Home and Search
   *  open only from Me's Discovery button. Means nothing without `discovery`. */
  discoveryInBar: boolean;
};

const APP_FEATURES: Record<App, AppFeatures> = {
  consumer: { bids: true, discovery: true, discoveryInBar: false },
  business: { bids: true, discovery: true, discoveryInBar: true },
  mini: { bids: false, discovery: false, discoveryInBar: false },
};

export const features: AppFeatures = APP_FEATURES[thisApp];

/** Where a place's name leads: its page, or in Mini the guest's card there
 *  (which goes back to the Wallet when the place is not one of theirs). */
export function placePath(placeId: string): string {
  const id = encodeURIComponent(placeId);
  return features.discovery ? `/place/${id}` : `/wallet/place/${id}`;
}
