// THE ONE SOURCE of what a capability is to the Business app and of the
// capability each place page belongs to (MESITA-7700, MESITA-7723).
// Hand-edited here; the phone's Business app gets a byte-identical copy
// (`deno task sync-shared`), so this file imports nothing.

/** Capabilities (MESITA-7700): Mesita's five global switches, as
 *  business-identity-get answers them. Off hides the whole product: no row,
 *  no sub-page, and its address opens nothing. */
export type Capabilities = { reservations: boolean; payments: boolean; card: boolean; premier: boolean; rewards: boolean };
export type CapabilityName = keyof Capabilities;

/** Mesita with no switch touched: what an older server or a failed read means. */
export const CAPABILITY_DEFAULTS: Capabilities = { reservations: true, payments: true, card: false, premier: true, rewards: false };

/** The capability each place page belongs to, or null for none. EVERY page is
 *  here: `PlaceTab`, on the web and on the phone, does not compile without its
 *  line, so a new page (Rewards, Card) says which switch hides it. Payments
 *  holds the Payments page, the bids and Activity's money lists; Customers and
 *  Engagement stay, without their money figures. */
export const PAGE_CAPABILITY = {
  bids: "payments",
  customers: null,
  views: null,
  likes: null,
  bookings: "reservations",
  visits: "payments",
  vouchers: "payments",
  "past-bids": "payments",
  gifts: "payments",
  money: "payments",
  payouts: "payments",
  profile: null,
  payments: "payments",
  premier: "premier",
  settings: null,
  admin: null,
} as const satisfies Record<string, CapabilityName | null>;
