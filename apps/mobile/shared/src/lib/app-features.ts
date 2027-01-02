import { thisApp, type App } from "./other-app";

// WHAT EACH APP HAS (docs/mobile-app/two-apps.md, MESITA-8063, MESITA-8153).
// Mesita and Mesita Wallet draw the same shared screens; where they differ,
// the screen asks one of these switches, never the app's name. A new app fills
// its own row: the Record does not compile without it.

type AppFeatures = {
  /** Bid Credits: sending one, and every way in to it. Off everywhere since
   *  Bid Credits left the MVP (MESITA-8235); docs/future/bids.md brings it back. */
  bids: boolean;
  /** The tickets of bids already sent, kept while `bids` is off: the money a
   *  won bid left is still the guest's. */
  bidTickets: boolean;
  /** Any place on Mesita: Home and Search in the bar, a place's own page,
   *  Liked, Add a place, Share. Off (Mesita Wallet): only the
   *  guest's own places, and their cards are the first tab. */
  discovery: boolean;
};

const APP_FEATURES: Record<App, AppFeatures> = {
  consumer: { bids: false, bidTickets: true, discovery: true },
  business: { bids: true, bidTickets: true, discovery: true },
  wallet: { bids: false, bidTickets: false, discovery: false },
};

export const features: AppFeatures = APP_FEATURES[thisApp];

/** Where an old way in to a bid leads while `bids` is off: Buy Credits' list. */
export const BUY_CREDITS = { pathname: "/pay/places", params: { door: "prepay" } } as const;

/** Where the guest's cards are: Mesita's Wallet tab, Mesita Wallet's first page. */
export const CARDS_PATH = features.discovery ? "/wallet" : "/";

/** Where a place's name leads: its page, or in Mesita Wallet the guest's card
 *  there (which goes back to the Wallet when the place is not one of theirs). */
export function placePath(placeId: string): string {
  const id = encodeURIComponent(placeId);
  return features.discovery ? `/place/${id}` : `/wallet/place/${id}`;
}
