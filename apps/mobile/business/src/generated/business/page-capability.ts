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

/** The capabilities one place has: Mesita's own, and Rewards early at a place
 *  on Mesita's list of test places (MESITA-7708), as the server's gate reads it. */
export function capabilitiesAt(capabilities: Capabilities, rewardsTestPlaces: readonly string[], placeId: string | null): Capabilities {
  return capabilities.rewards || !placeId || !rewardsTestPlaces.includes(placeId) ? capabilities : { ...capabilities, rewards: true };
}

/** What a page needs: one capability, any one of several (Activity › Visits
 *  holds a visit's bill and its reward, MESITA-7750), or none. */
export type PageNeeds = CapabilityName | readonly CapabilityName[] | null;

/** Whether a page that needs this exists with these capabilities. */
export function needsMet(needs: PageNeeds, capabilities: Capabilities): boolean {
  return needs === null || (typeof needs === "string" ? [needs] : needs).some((name) => capabilities[name]);
}

/** The capability each place page belongs to, or null for none. EVERY page is
 *  here: `PlaceTab`, on the web and on the phone, does not compile without its
 *  line, so a new page says which switch hides it. Payments
 *  holds the Payments page, the bids and Activity's money lists; Customers and
 *  Engagement stay, without their money figures. */
export const PAGE_CAPABILITY = {
  customers: null,
  views: null,
  likes: null,
  bookings: "reservations",
  visits: ["payments", "rewards"],
  vouchers: "payments",
  "past-bids": "payments",
  gifts: "payments",
  money: "payments",
  payouts: "payments",
  profile: null,
  rewards: "rewards",
  payments: "payments",
  card: "card",
  premier: "premier",
  settings: null,
  admin: null,
} as const satisfies Record<string, PageNeeds>;
